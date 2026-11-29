import { z } from "zod";
import { body, HttpError, route } from "@/lib/core";
import { MIN_PASSWORD } from "@/lib/auth";
import { get, run } from "@/lib/db";
import { hashPassword, sha256, verifyPassword } from "@/lib/security";

export const GET = route(async (_req, _p, user) => ({ user }));

// PATCH /api/me: change your own password (other devices are signed out).
export const PATCH = route(async (req, _p, user) => {
  const { current, next } = await body(req, z.object({ current: z.string().min(1).max(200), next: z.string().min(MIN_PASSWORD).max(200) }));
  const row = get<{ password_hash: string }>("select password_hash from users where id = ?", user.id);
  if (!row || !verifyPassword(current, row.password_hash)) throw new HttpError(403, "Contraseña actual incorrecta");
  run("update users set password_hash = ? where id = ?", hashPassword(next), user.id);
  run("delete from sessions where user_id = ? and token_hash != ?", user.id, sha256((req.headers.get("authorization") ?? "").slice(7)));
  return { ok: true };
});
