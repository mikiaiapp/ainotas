// Re-transcribe the same audio with another provider, to compare quality. Does not replace the current one unless asked.
import { z } from "zod";
import { body, HttpError, ownRecording, route } from "@/lib/core";
import { all, newId, nowIso, run } from "@/lib/db";
import { enqueue } from "@/lib/queue";
import { readProviderCfg } from "@/lib/settings";
import { isSttProvider, providers } from "@/lib/stt";

export const POST = route<{ id: string }>(async (req, { id }, user) => {
  const rec = ownRecording<{ id: string; audio_path: string | null; status: string }>(user, id, "id, audio_path, status");
  const i = await body(req, z.object({ provider: z.string(), use: z.boolean().default(false) }));
  if (!isSttProvider(i.provider)) throw new HttpError(400, "Unknown provider");
  const p = providers[i.provider];
  if (p.needsKey && !readProviderCfg("stt", p.id).apiKey) throw new HttpError(409, `${p.name} is not set up yet`);
  if (!rec.audio_path || rec.status === "uploading") throw new HttpError(409, "Recording has no audio yet");
  const runId = newId();
  run("insert into transcription_runs (id, recording_id, provider, model, status, created_at) values (?, ?, ?, ?, 'queued', ?)", runId, id, p.id, readProviderCfg("stt", p.id).model ?? p.defaultModel, nowIso());
  enqueue("transcribe", id, { runId, makeCurrent: i.use });
  return { run_id: runId };
});

export const GET = route<{ id: string }>(async (_req, { id }, user) => {
  ownRecording(user, id);
  return { runs: all("select id, provider, model, status, error, elapsed_ms, segment_count, created_at from transcription_runs where recording_id = ? order by created_at", id) };
});
