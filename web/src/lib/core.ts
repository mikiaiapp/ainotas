// HTTP helpers and authentication. Every route is authenticated by default (route); public ones use publicRoute.
// Family accounts: an admin creates accounts; everyone's recordings are private to them, admins included.
import { NextResponse } from "next/server";
import { z } from "zod";
import { get, nowIso, run } from "./db";
import { allow, sha256 } from "./security";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type User = { id: string; name: string; role: "admin" | "member" };

export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();

export function authenticate(req: Request): User {
  const h = req.headers.get("authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) throw new HttpError(401, "Not signed in");
  const hash = sha256(token);
  const u = get<User & { disabled: number }>(
    "select u.id, u.name, u.role, u.disabled from sessions s join users u on u.id = s.user_id where s.token_hash = ?", hash);
  if (!u || u.disabled) throw new HttpError(401, "Not signed in");
  run("update sessions set last_used_at = ? where token_hash = ?", nowIso(), hash);
  return { id: u.id, name: u.name, role: u.role };
}

export const requireAdmin = (u: User) => { if (u.role !== "admin") throw new HttpError(403, "Admins only"); };

export function limit(req: Request, bucket: string, max: number, windowMs: number) {
  if (!allow(`${bucket}:${clientIp(req)}`, max, windowMs)) throw new HttpError(429, "Too many requests");
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown = {};
  try { raw = await req.json(); } catch { /* empty body allowed if the schema allows it */ }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, "Invalid input");
  return parsed.data;
}

export const uuid = z.string().uuid();
export const needId = (id: string) => { if (!uuid.safeParse(id).success) throw new HttpError(404, "Not found"); return id; };

/** The recording must exist AND belong to this user; otherwise 404 (never reveal that someone else's exists). */
export function ownRecording<T = { id: string }>(user: User, id: string, cols = "id"): T {
  needId(id);
  const r = get<T>(`select ${cols} from recordings where id = ? and user_id = ?`, id, user.id);
  if (!r) throw new HttpError(404, "Not found");
  return r;
}

type Ctx<P> = { params: Promise<P> };
function wrap<P>(fn: (req: Request, params: P, user: User | null) => Promise<Response | object>, authed: boolean) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const user = authed ? authenticate(req) : null;
      const out = await fn(req, await ctx.params, user);
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error("route error:", e instanceof Error ? e.message : "unknown");
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  };
}

/** Authenticated route: the handler always receives the signed-in user. */
export const route = <P = Record<string, never>>(fn: (req: Request, params: P, user: User) => Promise<Response | object>) =>
  wrap<P>((req, p, u) => fn(req, p, u as User), true);

/** Public route (health, setup, login, signed media, share page audio). */
export const publicRoute = <P = Record<string, never>>(fn: (req: Request, params: P) => Promise<Response | object>) =>
  wrap<P>((req, p) => fn(req, p), false);
