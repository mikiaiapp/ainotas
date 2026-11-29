// Connection to YOUR server: session storage (secure on the phone), and a small HTTP client.
// Closed accounts: e-mail + password, then the code of the authenticator app (mandatory). The server gives the session only after both.
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import type { Me } from "./types";

// ---------- storage: SecureStore on the phone, localStorage in the browser ----------
const store = {
  async get(k: string): Promise<string | null> {
    try { return Platform.OS === "web" ? globalThis.localStorage?.getItem(k) ?? null : await SecureStore.getItemAsync(k); } catch { return null; }
  },
  async set(k: string, v: string) {
    try { if (Platform.OS === "web") globalThis.localStorage?.setItem(k, v); else await SecureStore.setItemAsync(k, v); } catch { /* keep in memory only */ }
  },
  async del(k: string) {
    try { if (Platform.OS === "web") globalThis.localStorage?.removeItem(k); else await SecureStore.deleteItemAsync(k); } catch { /* ignore */ }
  },
};

export type Session = { url: string; token: string; user: Me };
type Snap = { ready: boolean; session: Session | null; version: number; lastUrl: string };
let snap: Snap = { ready: false, session: null, version: 0, lastUrl: "" };
const listeners = new Set<() => void>();
const set = (patch: Partial<Snap>) => { snap = { ...snap, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const useSnap = () => useSyncExternalStore(subscribe, () => snap, () => snap);
export const useSession = () => { const s = useSnap(); return { ready: s.ready, session: s.session, lastUrl: s.lastUrl }; };
export const currentSession = () => snap.session;
/** Tell every screen to reload its data (after a change). */
export const invalidate = () => set({ version: snap.version + 1 });

export async function loadSession() {
  const raw = await store.get("ainotas.session");
  const lastUrl = (await store.get("ainotas.lastUrl")) ?? "";
  let session: Session | null = null;
  try { session = raw ? (JSON.parse(raw) as Session) : null; } catch { session = null; }
  set({ ready: true, session, lastUrl });
}

async function saveSession(session: Session | null) {
  if (session) { await store.set("ainotas.session", JSON.stringify(session)); await store.set("ainotas.lastUrl", session.url); }
  else await store.del("ainotas.session");
  set({ session, lastUrl: session?.url ?? snap.lastUrl });
}

// ---------- HTTP ----------
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const normalizeUrl = (u: string) => {
  let s = u.trim().replace(/\/+$/, "");
  if (s && !/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s;
};

const friendly: Record<number, string> = {
  400: "Los datos no son válidos.", 401: "Correo o contraseña incorrectos.", 403: "No tienes permiso para esto.", 404: "No se encontró.",
  409: "No se puede hacer ahora mismo.", 413: "El archivo es demasiado grande.", 429: "Demasiados intentos. Espera un minuto.", 500: "Error del servidor.",
};

export async function rawFetch(path: string, init: RequestInit & { baseUrl?: string; auth?: boolean } = {}): Promise<Response> {
  const { baseUrl, auth = true, headers, ...rest } = init;
  const base = baseUrl ?? snap.session?.url;
  if (!base) throw new ApiError(0, "No hay servidor configurado.");
  const h: Record<string, string> = { ...(headers as Record<string, string>) };
  if (auth && snap.session) h.Authorization = `Bearer ${snap.session.token}`;
  try { return await fetch(`${base}${path}`, { ...rest, headers: h }); }
  catch { throw new ApiError(0, "No se pudo conectar con el servidor. Comprueba la dirección y tu conexión."); }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown, opts: { baseUrl?: string; auth?: boolean } = {}): Promise<T> {
  const res = await rawFetch(path, { method, ...opts, headers: body !== undefined ? { "content-type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const isJson = (res.headers.get("content-type") ?? "").includes("json");
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    if (res.status === 401 && snap.session && opts.auth !== false) await saveSession(null); // token expired or revoked
    const serverMsg = (data as { error?: string } | null)?.error;
    const known = serverMsg && !/^(Not found|Not signed in|Invalid input|Server error|Forbidden)$/i.test(serverMsg) ? serverMsg : "";
    throw new ApiError(res.status, known || friendly[res.status] || `Error ${res.status}`);
  }
  return data as T;
}

// ---------- sign in / out ----------
export async function checkServer(url: string): Promise<void> {
  await api("GET", "/api/health", undefined, { baseUrl: normalizeUrl(url), auth: false });
}

const open = <T,>(url: string, path: string, body: object) => api<T>("POST", path, body, { baseUrl: normalizeUrl(url), auth: false });

export type LoginStep = { requires2fa?: boolean; requires2faSetup?: boolean; ticket: string };
/** Step 1: e-mail + password. The server answers with the next step; it never gives a session yet. */
export const loginStart = (url: string, email: string, password: string) => open<LoginStep>(url, "/api/auth/login", { email: email.trim(), password });
/** Step 2: the 6-digit code of the authenticator app -> session. */
export async function loginCode(url: string, ticket: string, code: string) {
  const r = await open<{ token: string; user: Me }>(url, "/api/auth/login/2fa", { ticket, code: code.trim() });
  await saveSession({ url: normalizeUrl(url), token: r.token, user: r.user });
}
/** First sign-in: get the authenticator secret, then confirm it with its first code -> session. */
export const setup2fa = (url: string, ticket: string) => open<{ secret: string; otpauth: string }>(url, "/api/auth/2fa/setup", { ticket });
export async function enable2fa(url: string, ticket: string, code: string) {
  const r = await open<{ token: string; user: Me }>(url, "/api/auth/2fa/enable", { ticket, code: code.trim() });
  await saveSession({ url: normalizeUrl(url), token: r.token, user: r.user });
}
export const registerAccount = (url: string, email: string, password: string) => open<{ message: string }>(url, "/api/auth/register", { email: email.trim(), password });
export const resendVerification = (url: string, email: string) => open<{ message: string }>(url, "/api/auth/resend", { email: email.trim() });
export const forgotPassword = (url: string, email: string) => open<{ message: string }>(url, "/api/auth/forgot", { email: email.trim() });

export async function logout(everywhere = false) {
  try { await api("POST", "/api/logout", everywhere ? { all: true } : {}); } catch { /* sign out locally anyway */ }
  await saveSession(null);
}
