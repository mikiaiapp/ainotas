import { z } from "zod";
import { body, HttpError, needId, route } from "@/lib/core";
import { get, nowIso, run } from "@/lib/db";

const Patch = z.object({
  include_summary: z.boolean().optional(), include_transcript: z.boolean().optional(), include_mindmap: z.boolean().optional(),
  include_tasks: z.boolean().optional(), include_audio: z.boolean().optional(),
  expires_at: z.string().datetime().nullable().optional(), revoke: z.boolean().optional(),
});

export const PATCH = route<{ id: string }>(async (req, { id }, user) => {
  needId(id);
  if (!get("select 1 as ok from share_links s join recordings r on r.id = s.recording_id where s.id = ? and r.user_id = ?", id, user.id)) throw new HttpError(404, "Not found");
  const { revoke, ...rest } = await body(req, Patch);
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined) continue;
    run(`update share_links set ${k} = ? where id = ?`, typeof v === "boolean" ? +v : v, id); // keys come from the zod schema, never from input
  }
  if (revoke) run("update share_links set revoked_at = ? where id = ?", nowIso(), id);
  return { ok: true };
});
