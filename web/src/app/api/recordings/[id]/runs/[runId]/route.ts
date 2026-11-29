import { HttpError, needId, ownRecording, route } from "@/lib/core";
import { all, get, nowIso, run } from "@/lib/db";
import { enqueue } from "@/lib/queue";

type P = { id: string; runId: string };

// GET: the transcript of one run, for side-by-side comparison.
export const GET = route<P>(async (_req, { id, runId }, user) => {
  ownRecording(user, id); needId(runId);
  const r = get("select id, provider, model, status, error, elapsed_ms, segment_count from transcription_runs where id = ? and recording_id = ?", runId, id);
  if (!r) throw new HttpError(404, "Not found");
  return {
    run: r,
    speakers: all("select id, label, display_name from speakers where run_id = ?", runId),
    segments: all("select id, seq, start_ms, end_ms, speaker_id, text from transcript_segments where run_id = ? order by seq", runId),
  };
});

// POST: make this transcript the current one and regenerate summary, map and tasks from it.
export const POST = route<P>(async (_req, { id, runId }, user) => {
  ownRecording(user, id); needId(runId);
  const r = get<{ status: string }>("select status from transcription_runs where id = ? and recording_id = ?", runId, id);
  if (!r) throw new HttpError(404, "Not found");
  if (r.status !== "done") throw new HttpError(409, "That transcription is not finished");
  run("update recordings set current_run_id = ?, status = 'processing', updated_at = ? where id = ?", runId, nowIso(), id);
  enqueue("notes", id);
  return { status: "processing" };
});
