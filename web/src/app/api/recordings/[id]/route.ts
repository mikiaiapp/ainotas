import { rmSync } from "node:fs";
import { z } from "zod";
import { all, deleteSegmentsFts, get, run, tx } from "@/lib/db";
import { body, ownRecording, route } from "@/lib/core";

type P = { id: string };

export const GET = route<P>(async (_req, { id }, user) => {
  const rec = ownRecording<{ current_run_id: string | null; audio_path: string | null } & Record<string, unknown>>(user, id, "*");
  const run_id = rec.current_run_id ?? "";
  const mm = get<{ tree_json: string }>("select tree_json from mind_maps where recording_id = ?", id);
  const { audio_path, user_id: _owner, ...recording } = rec as typeof rec & { user_id?: string };
  const th = get<{ id: string }>("select id from chat_threads where recording_id = ? order by created_at desc limit 1", id);
  const chat = th ? all<{ id: string; role: string; content: string; citations: string }>("select id, role, content, citations from chat_messages where thread_id = ? order by created_at", th.id)
    .map((m) => ({ ...m, citations: JSON.parse(m.citations) as unknown })) : [];
  return {
    chat_thread_id: th?.id ?? null, chat,
    recording: { ...recording, has_audio: !!audio_path },
    speakers: all("select id, label, display_name from speakers where run_id = ?", run_id),
    segments: all("select id, seq, start_ms, end_ms, speaker_id, text from transcript_segments where run_id = ? order by seq", run_id),
    summary: get("select id, template_id, content_md, model, created_at from summaries where recording_id = ? and is_current = 1", id) ?? null,
    key_ideas: all("select id, text, start_ms, position from key_ideas where recording_id = ? order by position", id),
    mind_map: mm ? JSON.parse(mm.tree_json) : null,
    tasks: all("select id, speaker_id, text, due_on, done, start_ms from action_items where recording_id = ? order by created_at", id).map((t) => ({ ...t, done: !!t.done })),
    runs: all("select id, provider, model, status, error, elapsed_ms, segment_count, created_at from transcription_runs where recording_id = ? order by created_at", id),
  };
});

export const PATCH = route<P>(async (req, { id }, user) => {
  ownRecording(user, id);
  const i = await body(req, z.object({ title: z.string().min(1).max(120).optional(), language: z.string().max(10).nullable().optional() }));
  if (i.title !== undefined) run("update recordings set title = ?, updated_at = datetime('now') where id = ?", i.title, id);
  if (i.language !== undefined) run("update recordings set language = ? where id = ?", i.language, id);
  return { ok: true };
});

export const DELETE = route<P>(async (_req, { id }, user) => {
  const rec = ownRecording<{ id: string; audio_path: string | null }>(user, id, "id, audio_path");
  tx(() => { deleteSegmentsFts("recording_id", id); run("delete from jobs where recording_id = ?", id); run("delete from recordings where id = ?", id); });
  if (rec.audio_path) rmSync(rec.audio_path, { force: true });
  return { ok: true };
});
