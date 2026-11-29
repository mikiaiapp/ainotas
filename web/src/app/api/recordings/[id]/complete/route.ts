import { statSync } from "node:fs";
import { z } from "zod";
import { body, HttpError, ownRecording, route } from "@/lib/core";
import { newId, nowIso, run } from "@/lib/db";
import { probeDuration } from "@/lib/media";
import { enqueue } from "@/lib/queue";
import { effectiveProvider, readProviderCfg } from "@/lib/settings";
import { isSttProvider, providers } from "@/lib/stt";

// POST /api/recordings/:id/complete: audio is fully uploaded. Starts transcription with YOUR selected provider. No quotas.
// duration_s is optional (imported files): the server measures it with ffprobe when available.
export const POST = route<{ id: string }>(async (req, { id }, user) => {
  const rec = ownRecording<{ id: string; status: string; audio_path: string | null }>(user, id, "id, status, audio_path");
  const i = await body(req, z.object({ duration_s: z.number().int().min(1).max(24 * 3600).optional() }));
  if (rec.status !== "uploading" && rec.status !== "failed") return { status: rec.status }; // idempotent
  if (!rec.audio_path || statSync(rec.audio_path).size === 0) throw new HttpError(409, "Audio not uploaded yet");

  const provider = effectiveProvider("stt", user.id);
  if (!isSttProvider(provider)) throw new HttpError(409, "Choose a transcription provider in Settings");
  const p = providers[provider];
  if (p.needsKey && !readProviderCfg("stt", provider).apiKey) throw new HttpError(409, `${p.name} is not set up yet. Ask the admin to add its key or pick another provider`);

  const duration = i.duration_s ?? probeDuration(rec.audio_path);
  const runId = newId();
  run("update recordings set status = 'processing', duration_s = ?, failure_reason = null, current_run_id = null, updated_at = ? where id = ?", duration, nowIso(), id);
  run("insert into transcription_runs (id, recording_id, provider, model, status, created_at) values (?, ?, ?, ?, 'queued', ?)", runId, id, provider, readProviderCfg("stt", provider).model ?? p.defaultModel, nowIso());
  enqueue("transcribe", id, { runId, makeCurrent: true });
  return { status: "processing", run_id: runId };
});
