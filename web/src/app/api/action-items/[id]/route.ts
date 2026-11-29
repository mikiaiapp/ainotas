import { z } from "zod";
import { body, HttpError, needId, route } from "@/lib/core";
import { get, run } from "@/lib/db";

const Patch = z.object({ done: z.boolean().optional(), text: z.string().min(1).max(300).optional(), due_on: z.string().date().nullable().optional() });

export const PATCH = route<{ id: string }>(async (req, { id }, user) => {
  needId(id);
  if (!get("select 1 as ok from action_items a join recordings r on r.id = a.recording_id where a.id = ? and r.user_id = ?", id, user.id)) throw new HttpError(404, "Not found");
  const i = await body(req, Patch);
  if (i.done !== undefined) run("update action_items set done = ? where id = ?", +i.done, id);
  if (i.text !== undefined) run("update action_items set text = ? where id = ?", i.text, id);
  if (i.due_on !== undefined) run("update action_items set due_on = ? where id = ?", i.due_on, id);
  return { ok: true };
});
