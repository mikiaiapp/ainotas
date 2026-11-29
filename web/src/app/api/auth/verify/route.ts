import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { hashLink } from "@/lib/auth";
import { get, run } from "@/lib/db";

export const POST = publicRoute(async (req) => {
  limit(req, "verify", 20, 60_000);
  const { token } = await body(req, z.object({ token: z.string().min(10).max(200) }));
  const u = get<{ id: string }>("select id from users where verify_hash = ?", hashLink(token));
  if (!u) throw new HttpError(400, "Token inválido o expirado");
  run("update users set verified = 1, verify_hash = null where id = ?", u.id);
  return { ok: true };
});
