// In-process job queue backed by SQLite. One job at a time (kind to a NAS), retries with backoff,
// jobs survive restarts (a job left "running" by a crash goes back to "queued").
import { all, deleteSegmentsFts, get, newId, nowIso, run, tx } from "./db";
import { providers } from "./stt";
import { generateNotes } from "./notes";
import { effectiveProvider, readProviderCfg } from "./settings";

const MAX_ATTEMPTS = 3;
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

export function enqueue(kind: "transcribe" | "notes", recordingId: string, payload: object = {}) {
  run("insert into jobs (id, kind, recording_id, payload, run_at, created_at) values (?, ?, ?, ?, ?, ?)", newId(), kind, recordingId, JSON.stringify(payload), nowIso(), nowIso());
  kick();
}

// ---------- handlers ----------
type Rec = { id: string; user_id: string; audio_path: string | null; language: string | null; template_id: string | null; current_run_id: string | null; title: string };

async function doTranscribe(recordingId: string, runId: string, makeCurrent: boolean) {
  const rec = get<Rec>("select * from recordings where id = ?", recordingId);
  const runRow = get<{ id: string; provider: string }>("select id, provider from transcription_runs where id = ?", runId);
  if (!rec || !runRow || !rec.audio_path) throw new Error("grabación o audio no encontrados");
  const provider = providers[runRow.provider];
  if (!provider) throw new Error(`proveedor desconocido: ${runRow.provider}`);
  run("update transcription_runs set status = 'running', error = null where id = ?", runId);

  const t0 = Date.now();
  const segs = await provider.transcribe({ audioPath: rec.audio_path, language: rec.language, cfg: readProviderCfg("stt", provider.id) });
  if (segs.length === 0) throw new Error("No se detectó voz en la grabación");

  tx(() => {
    deleteSegmentsFts("run_id", runId);
    run("delete from transcript_segments where run_id = ?", runId);
    run("delete from speakers where run_id = ?", runId);
    const labels = [...new Set(segs.map((s) => s.speaker ?? "1"))];
    const speakerId = new Map<string, string>();
    for (const l of labels) { const id = newId(); speakerId.set(l, id); run("insert into speakers (id, recording_id, run_id, label) values (?, ?, ?, ?)", id, recordingId, runId, `Hablante ${l}`); }
    segs.forEach((s, i) => {
      const id = newId();
      const r = run("insert into transcript_segments (id, recording_id, run_id, seq, start_ms, end_ms, speaker_id, text) values (?, ?, ?, ?, ?, ?, ?, ?)",
        id, recordingId, runId, i, s.start_ms, Math.max(s.end_ms, s.start_ms), speakerId.get(s.speaker ?? "1") ?? null, s.text);
      run("insert into segments_fts (rowid, text) values (?, ?)", r.lastInsertRowid as number, s.text);
    });
    run("update transcription_runs set status = 'done', elapsed_ms = ?, segment_count = ? where id = ?", Date.now() - t0, segs.length, runId);
    if (makeCurrent || !rec.current_run_id) {
      run("update recordings set current_run_id = ?, status = 'processing', failure_reason = null, updated_at = ? where id = ?", runId, nowIso(), recordingId);
    }
  });
  if (makeCurrent || !rec.current_run_id) enqueue("notes", recordingId);
}

async function doNotes(recordingId: string) {
  const rec = get<Rec>("select * from recordings where id = ?", recordingId);
  if (!rec?.current_run_id) throw new Error("no hay transcripción activa");
  const runId = rec.current_run_id;
  const segs = all<{ id: string; start_ms: number; text: string; label: string | null }>(
    `select g.id, g.start_ms, g.text, s.label from transcript_segments g left join speakers s on s.id = g.speaker_id where g.run_id = ? order by g.seq`, runId);
  const lines = segs.map((g) => `[${g.id} ${mmss(g.start_ms)} ${g.label ?? "Hablante"}] ${g.text}`).join("\n");
  const tpl = get<{ prompt: string }>("select prompt from templates where id = ?", rec.template_id ?? "")
    ?? get<{ prompt: string }>("select prompt from templates where is_builtin = 1 order by created_at limit 1")!;
  const notes = await generateNotes(lines, tpl.prompt, rec.language ?? "es", rec.user_id);
  const speakers = all<{ id: string; label: string }>("select id, label from speakers where run_id = ?", runId);
  const startOf = (sid?: string) => segs.find((g) => g.id === sid)?.start_ms ?? null;
  const modelName = effectiveProvider("llm", rec.user_id);

  tx(() => {
    run("update summaries set is_current = 0 where recording_id = ?", recordingId);
    const md = notes.summary.map((s) => `## ${s.heading}\n${s.bullets.map((b) => `- ${b}`).join("\n")}`).join("\n\n");
    run("insert into summaries (id, recording_id, template_id, content_md, model, created_at) values (?, ?, ?, ?, ?, ?)", newId(), recordingId, rec.template_id, md, modelName, nowIso());
    run("delete from key_ideas where recording_id = ?", recordingId);
    notes.key_ideas.forEach((k, i) => run("insert into key_ideas (id, recording_id, text, start_ms, position) values (?, ?, ?, ?, ?)", newId(), recordingId, k.text, startOf(k.segment_id), i));
    run("insert into mind_maps (recording_id, tree_json, updated_at) values (?, ?, ?) on conflict(recording_id) do update set tree_json = excluded.tree_json, updated_at = excluded.updated_at", recordingId, JSON.stringify(notes.mind_map), nowIso());
    run("delete from action_items where recording_id = ?", recordingId);
    for (const t of notes.tasks) {
      const sp = speakers.find((x) => x.label === t.speaker_label)?.id ?? null;
      run("insert into action_items (id, recording_id, speaker_id, text, due_on, start_ms, created_at) values (?, ?, ?, ?, ?, ?, ?)",
        newId(), recordingId, sp, t.text, /^\d{4}-\d{2}-\d{2}$/.test(t.due_on ?? "") ? t.due_on! : null, startOf(t.segment_id), nowIso());
    }
    const title = rec.title === "Nueva grabación" ? notes.title || rec.title : rec.title;
    run("update recordings set status = 'ready', title = ?, failure_reason = null, updated_at = ? where id = ?", title, nowIso(), recordingId);
  });
}

// ---------- worker ----------
const g = globalThis as unknown as { __notasWorker?: { timer: NodeJS.Timeout; busy: boolean } };

async function tick() {
  const w = g.__notasWorker;
  if (!w || w.busy) return;
  const job = get<{ id: string; kind: string; recording_id: string; payload: string; attempts: number }>(
    "select id, kind, recording_id, payload, attempts from jobs where status = 'queued' and run_at <= ? order by created_at limit 1", nowIso());
  if (!job) return;
  w.busy = true;
  run("update jobs set status = 'running', attempts = attempts + 1 where id = ?", job.id);
  const payload = JSON.parse(job.payload) as { runId?: string; makeCurrent?: boolean };
  try {
    if (job.kind === "transcribe") await doTranscribe(job.recording_id, payload.runId!, !!payload.makeCurrent);
    else await doNotes(job.recording_id);
    run("update jobs set status = 'done', error = null where id = ?", job.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "error desconocido";
    console.error(`job ${job.kind} failed (attempt ${job.attempts + 1}):`, msg);
    if (job.attempts + 1 < MAX_ATTEMPTS) {
      run("update jobs set status = 'queued', error = ?, run_at = ? where id = ?", msg, new Date(Date.now() + 15000 * 2 ** job.attempts).toISOString(), job.id);
    } else {
      run("update jobs set status = 'failed', error = ? where id = ?", msg, job.id);
      if (job.kind === "transcribe" && payload.runId) run("update transcription_runs set status = 'failed', error = ? where id = ?", msg, payload.runId);
      const rec = get<{ current_run_id: string | null }>("select current_run_id from recordings where id = ?", job.recording_id);
      if (job.kind === "notes" || !rec?.current_run_id) run("update recordings set status = 'failed', failure_reason = ?, updated_at = ? where id = ?", msg, nowIso(), job.recording_id);
    }
  } finally { w.busy = false; }
  setImmediate(() => void tick());
}

export function kick() { if (g.__notasWorker) setImmediate(() => void tick()); }

export function startWorker() {
  if (g.__notasWorker) return;
  run("update jobs set status = 'queued' where status = 'running'");
  g.__notasWorker = { timer: setInterval(() => void tick(), 2000), busy: false };
  g.__notasWorker.timer.unref?.();
  void tick();
}
