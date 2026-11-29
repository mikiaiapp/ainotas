// Account logic shared by the /api/auth routes: sessions, lock-out after failed attempts, one-time link tokens.
import { createHash, randomBytes } from "node:crypto";
import { get, nowIso, run } from "./db";
import { HttpError, toUser, type User } from "./core";
import { sha256 } from "./security";
import { appUrl } from "./config";

export const SESSION_DAYS = 30, MAX_FAILS = 5, LOCK_MIN = 15, MIN_PASSWORD = 10;

export type Row = {
  id: string; email: string; password_hash: string; verified: number; verify_hash: string | null; reset_hash: string | null; reset_expires: string | null;
  totp_secret: string | null; totp_enabled: number; totp_step: number; failed_count: number; locked_until: string | null; disabled: number;
};
export const byEmail = (email: string) => get<Row>("select * from users where email = ?", email.trim().toLowerCase());
export const byId = (id: string) => get<Row>("select * from users where id = ?", id);

export function startSession(u: Row): { token: string; user: User } {
  const token = randomBytes(32).toString("base64url");
  const exp = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  run("insert into sessions (token_hash, user_id, created_at, last_used_at, expires_at) values (?, ?, ?, ?, ?)", sha256(token), u.id, nowIso(), nowIso(), exp);
  run("delete from sessions where expires_at < ?", nowIso());
  return { token, user: toUser(u) };
}

export function assertNotLocked(u: Row) {
  if (u.locked_until && u.locked_until > nowIso()) throw new HttpError(429, "Demasiados intentos fallidos. Espera 15 minutos.");
}
/** Count a failed password / code. After MAX_FAILS the account is locked for LOCK_MIN minutes. */
export function failed(u: Row) {
  const n = (u.failed_count ?? 0) + 1;
  if (n >= MAX_FAILS) run("update users set failed_count = 0, locked_until = ? where id = ?", new Date(Date.now() + LOCK_MIN * 60_000).toISOString(), u.id);
  else run("update users set failed_count = ? where id = ?", n, u.id);
}
export const cleared = (u: Row) => { if (u.failed_count || u.locked_until) run("update users set failed_count = 0, locked_until = null where id = ?", u.id); };

/** One-time 32-byte token for e-mail links: only its hash is stored. */
export const linkToken = () => { const t = randomBytes(32).toString("hex"); return { token: t, hash: createHash("sha256").update(t).digest("hex") }; };
export const hashLink = (t: string) => createHash("sha256").update(t).digest("hex");
export const link = (action: "verify" | "reset", token: string) => `${appUrl()}/?action=${action}&token=${token}`;
