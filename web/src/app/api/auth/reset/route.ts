import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { hashLink, MIN_PASSWORD } from "@/lib/auth";
import { get, nowIso, run } from "@/lib/db";
import { hashPassword } from "@/lib/security";

// New password from the e-mail link. The token is single use; every open session is closed. The second factor stays required.
export const POST = publicRoute(async (req) => {
  limit(req, "reset", 10, 60_000);
  const { token, password } = await body(req, z.object({ token: z.string().min(10).max(200), password: z.string().min(1).max(200) }));
  if (password.length < MIN_PASSWORD) throw new HttpError(400, `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`);
  const u = get<{ id: string; reset_expires: string | null }>("select id, reset_expires from users where reset_hash = ?", hashLink(token));
  if (!u || !u.reset_expires || u.reset_expires < nowIso()) throw new HttpError(400, "Enlace inválido o expirado");
  run("update users set password_hash = ?, reset_hash = null, reset_expires = null, failed_count = 0, locked_until = null, verified = 1, verify_hash = null where id = ?", hashPassword(password), u.id);
  run("delete from sessions where user_id = ?", u.id);
  return { ok: true };
});
