// Passkeys (WebAuthn): Face ID / fingerprint / device PIN instead of password + authenticator code. Additive to the normal sign-in.
// Contract of the user standard: discoverable credentials, userVerification required, attestation none, one-use challenges of 5 minutes,
// origin + domain + signature + counter checked. The domain comes from APP_URL (or WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN); https or localhost only.
import { createHash, randomBytes } from "node:crypto";
import { appName, appUrl } from "./config";
import { HttpError } from "./core";

export function rp(): { id: string; origin: string } {
  const u = new URL(appUrl());
  const id = process.env.WEBAUTHN_RP_ID || u.hostname, origin = process.env.WEBAUTHN_ORIGIN || u.origin;
  if (!/^https:/.test(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) throw new HttpError(503, "Las claves de acceso necesitan una dirección https.");
  return { id, origin };
}
export const rpName = () => appName();
export const userHandle = (userId: string) => new Uint8Array(createHash("sha256").update(`ainotas:${userId}`).digest());

type Challenge = { challenge: string; userId: string | null; kind: "register" | "login"; exp: number };
const g = globalThis as unknown as { __notasChallenges?: Map<string, Challenge> };
const store = () => (g.__notasChallenges ??= new Map<string, Challenge>());

/** In memory, one use, 5 minutes. */
export function saveChallenge(kind: Challenge["kind"], challenge: string, userId: string | null): string {
  const m = store(), now = Date.now();
  for (const [k, v] of m) if (v.exp < now) m.delete(k);
  const id = randomBytes(16).toString("base64url");
  m.set(id, { challenge, userId, kind, exp: now + 300_000 });
  return id;
}
export function takeChallenge(id: string, kind: Challenge["kind"]): Challenge | null {
  const m = store(), c = m.get(id);
  m.delete(id);
  return c && c.kind === kind && c.exp > Date.now() ? c : null;
}
export const cleanName = (s: string) => s.replace(/[<>]/g, "").trim().slice(0, 40) || "Dispositivo";

/** Registration: the app sends only the browser's answer; the challenge is found by the value written in it. One use, same user. */
export function takeChallengeByValue(challenge: string, userId: string): boolean {
  const m = store();
  for (const [k, v] of m) {
    if (v.challenge !== challenge) continue;
    m.delete(k);
    return v.kind === "register" && v.userId === userId && v.exp > Date.now();
  }
  return false;
}
