import { z } from "zod";
import { body, HttpError, ownRecording, route } from "@/lib/core";
import { all, ftsQuery, get, newId, nowIso, run } from "@/lib/db";
import { answerQuestion } from "@/lib/notes";

const MAX_CHARS = 120_000;
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

// POST /api/recordings/:id/ask: answer from the transcript; citations must exist in what we sent.
export const POST = route<{ id: string }>(async (req, { id }, user) => {
  const rec = ownRecording<{ id: string; status: string; current_run_id: string | null }>(user, id, "id, status, current_run_id");
  const { question, thread_id } = await body(req, z.object({ question: z.string().min(1).max(500), thread_id: z.string().uuid().optional() }));
  if (rec.status !== "ready" || !rec.current_run_id) throw new HttpError(409, "Recording is not ready");

  type Seg = { id: string; start_ms: number; text: string; label: string | null; display_name: string | null };
  const base = `select g.id, g.start_ms, g.text, s.label, s.display_name from transcript_segments g left join speakers s on s.id = g.speaker_id where g.run_id = ?`;
  let segs = all<Seg>(`${base} order by g.seq`, rec.current_run_id);
  if (segs.reduce((n, g) => n + g.text.length, 0) > MAX_CHARS) {
    const fts = ftsQuery(question);
    segs = fts ? all<Seg>(`${base} and g.rowid in (select rowid from segments_fts where segments_fts match ? limit 40) order by g.seq`, rec.current_run_id, fts.split(" ").join(" OR ")) : segs.slice(0, 200);
  }
  const sent = new Set(segs.map((g) => g.id));
  const excerpts = segs.map((g) => `[${g.id} ${mmss(g.start_ms)} ${g.display_name ?? g.label ?? "Hablante"}] ${g.text}`).join("\n");

  let thread = thread_id;
  if (thread && !get("select 1 as ok from chat_threads where id = ? and recording_id = ?", thread, id)) throw new HttpError(404, "Thread not found");
  if (!thread) { thread = newId(); run("insert into chat_threads (id, recording_id, created_at) values (?, ?, ?)", thread, id, nowIso()); }

  const out = await answerQuestion(excerpts, question, user.id);
  const citations = out.citations.filter((c) => sent.has(c)).map((c) => ({ segment_id: c, start_ms: segs.find((g) => g.id === c)?.start_ms ?? 0 }));
  run("insert into chat_messages (id, thread_id, role, content, created_at) values (?, ?, 'user', ?, ?)", newId(), thread, question, nowIso());
  run("insert into chat_messages (id, thread_id, role, content, citations, created_at) values (?, ?, 'assistant', ?, ?, ?)", newId(), thread, out.answer, JSON.stringify(citations), nowIso());
  return { thread_id: thread, answer: out.answer, citations };
});
