import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { get, nowIso, run } from "@/lib/db";
import { allow, randomToken, sha256, verifyPassword } from "@/lib/security";

// Same error for unknown user, wrong password and disabled account, so names cannot be probed.
export const POST = publicRoute(async (req) => {
  limit(req, "login", 10, 60_000);
  const { name, password } = await body(req, z.object({ name: z.string().trim().min(1).max(40), password: z.string().min(1).max(200) }));
  if (!allow(`loginname:${name.toLowerCase()}`, 8, 60_000)) throw new HttpError(429, "Too many requests");
  const u = get<{ id: string; name: string; role: string; password_hash: string; disabled: number }>(
    "select id, name, role, password_hash, disabled from users where name = ?", name);
  const fake = "scrypt$00000000000000000000000000000000$" + "0".repeat(128); // keeps timing similar when the user does not exist
  const okPw = verifyPassword(password, u?.password_hash ?? fake);
  if (!u || !okPw || u.disabled) throw new HttpError(401, "Wrong name or password");
  const token = randomToken();
  run("insert into sessions (token_hash, user_id, created_at, last_used_at) values (?, ?, ?, ?)", sha256(token), u.id, nowIso(), nowIso());
  return { token, user: { id: u.id, name: u.name, role: u.role } };
});
