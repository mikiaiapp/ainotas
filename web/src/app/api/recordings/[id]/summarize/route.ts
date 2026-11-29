import { z } from "zod";
import { body, HttpError, ownRecording, route } from "@/lib/core";
import { get, nowIso, run } from "@/lib/db";
import { enqueue } from "@/lib/queue";

// POST /api/recordings/:id/summarize: regenerate notes with another template (built-in or yours).
export const POST = route<{ id: string }>(async (req, { id }, user) => {
  const rec = ownRecording<{ id: string; status: string }>(user, id, "id, status");
  const { template_id } = await body(req, z.object({ template_id: z.string().uuid() }));
  if (!get("select 1 as ok from templates where id = ? and (is_builtin = 1 or user_id = ?)", template_id, user.id)) throw new HttpError(404, "Template not found");
  if (rec.status !== "ready") throw new HttpError(409, "Recording is not ready");
  run("update recordings set template_id = ?, status = 'processing', updated_at = ? where id = ?", template_id, nowIso(), id);
  enqueue("notes", id);
  return { status: "processing" };
});
