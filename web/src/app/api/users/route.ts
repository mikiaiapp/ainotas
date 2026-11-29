// Family accounts, managed by an admin. There is no open sign-up.
import { z } from "zod";
import { body, HttpError, requireAdmin, route } from "@/lib/core";
import { all, newId, nowIso, run } from "@/lib/db";
import { hashPassword } from "@/lib/security";

export const GET = route(async (_req, _p, user) => {
  requireAdmin(user);
  return { users: all("select u.id, u.name, u.role, u.disabled, u.created_at, (select count(*) from recordings r where r.user_id = u.id) as recordings from users u order by u.created_at") };
});

export const POST = route(async (req, _p, user) => {
  requireAdmin(user);
  const i = await body(req, z.object({
    name: z.string().trim().min(2).max(40), password: z.string().min(10).max(200), role: z.enum(["admin", "member"]).default("member") }));
  const id = newId();
  try { run("insert into users (id, name, password_hash, role, created_at) values (?, ?, ?, ?, ?)", id, i.name, hashPassword(i.password), i.role, nowIso()); }
  catch { throw new HttpError(409, "That name is already taken"); }
  return { id };
});
