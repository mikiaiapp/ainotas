import { rmSync } from "node:fs";
import { z } from "zod";
import { body, HttpError, needId, requireAdmin, route } from "@/lib/core";
import { all, deleteSegmentsFts, get, run, tx } from "@/lib/db";
import { hashPassword } from "@/lib/security";

type P = { id: string };
const adminCount = () => get<{ c: number }>("select count(*) as c from users where role = 'admin' and disabled = 0")!.c;

// PATCH: reset a password, change role, disable or enable an account.
export const PATCH = route<P>(async (req, { id }, user) => {
  requireAdmin(user); needId(id);
  const target = get<{ id: string; role: string; disabled: number }>("select id, role, disabled from users where id = ?", id);
  if (!target) throw new HttpError(404, "Not found");
  const i = await body(req, z.object({ password: z.string().min(10).max(200).optional(), role: z.enum(["admin", "member"]).optional(), disabled: z.boolean().optional() }));
  const losesAdmin = target.role === "admin" && target.disabled === 0 && (i.role === "member" || i.disabled === true);
  if (losesAdmin && adminCount() <= 1) throw new HttpError(409, "There must be at least one active admin");
  if (i.password) { run("update users set password_hash = ? where id = ?", hashPassword(i.password), id); run("delete from sessions where user_id = ?", id); }
  if (i.role) run("update users set role = ? where id = ?", i.role, id);
  if (i.disabled !== undefined) { run("update users set disabled = ? where id = ?", +i.disabled, id); if (i.disabled) run("delete from sessions where user_id = ?", id); }
  return { ok: true };
});

// DELETE: removes the account and ALL its recordings and audio files.
export const DELETE = route<P>(async (_req, { id }, user) => {
  requireAdmin(user); needId(id);
  const target = get<{ id: string; role: string; disabled: number }>("select id, role, disabled from users where id = ?", id);
  if (!target) throw new HttpError(404, "Not found");
  if (target.role === "admin" && target.disabled === 0 && adminCount() <= 1) throw new HttpError(409, "There must be at least one active admin");
  const recs = all<{ id: string; audio_path: string | null }>("select id, audio_path from recordings where user_id = ?", id);
  tx(() => {
    for (const r of recs) { deleteSegmentsFts("recording_id", r.id); run("delete from jobs where recording_id = ?", r.id); }
    run("delete from settings where key like ?", `u.${id}.%`);
    run("delete from users where id = ?", id); // cascades to sessions, recordings and everything below
  });
  for (const r of recs) if (r.audio_path) rmSync(r.audio_path, { force: true });
  return { ok: true };
});
