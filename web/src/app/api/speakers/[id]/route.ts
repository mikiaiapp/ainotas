import { z } from "zod";
import { body, HttpError, needId, route } from "@/lib/core";
import { get, run } from "@/lib/db";

export const PATCH = route<{ id: string }>(async (req, { id }, user) => {
  needId(id);
  if (!get("select 1 as ok from speakers s join recordings r on r.id = s.recording_id where s.id = ? and r.user_id = ?", id, user.id)) throw new HttpError(404, "Not found");
  const { display_name } = await body(req, z.object({ display_name: z.string().max(60).nullable() }));
  run("update speakers set display_name = ? where id = ?", display_name?.trim() || null, id);
  return { ok: true };
});
