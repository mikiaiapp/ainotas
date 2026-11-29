// Resolves a public share token. Unknown, revoked and expired tokens are indistinguishable (all return null).
import { all, get } from "./db";
import { sha256 } from "./security";

type Link = { id: string; recording_id: string; include_summary: number; include_transcript: number; include_mindmap: number; include_tasks: number; include_audio: number; expires_at: string | null; revoked_at: string | null };

export function loadShare(token: string) {
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
  const link = get<Link>("select * from share_links where token_hash = ?", sha256(token));
  if (!link || link.revoked_at) return null;
  if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) return null;
  const rec = get<{ id: string; title: string; started_at: string; duration_s: number | null; audio_path: string | null; status: string; current_run_id: string | null }>(
    "select id, title, started_at, duration_s, audio_path, status, current_run_id from recordings where id = ?", link.recording_id);
  if (!rec || rec.status !== "ready") return null;
  const id = rec.id;
  return {
    token, title: rec.title, startedAt: rec.started_at, durationS: rec.duration_s,
    hasAudio: !!(link.include_audio && rec.audio_path),
    speakers: all<{ id: string; label: string; display_name: string | null }>("select id, label, display_name from speakers where run_id = ?", rec.current_run_id ?? ""),
    segments: link.include_transcript ? all<{ id: string; start_ms: number; speaker_id: string | null; text: string }>("select id, start_ms, speaker_id, text from transcript_segments where run_id = ? order by seq", rec.current_run_id ?? "") : [],
    summaryMd: link.include_summary ? get<{ content_md: string }>("select content_md from summaries where recording_id = ? and is_current = 1", id)?.content_md ?? null : null,
    ideas: link.include_summary ? all<{ text: string; start_ms: number | null }>("select text, start_ms from key_ideas where recording_id = ? order by position", id) : [],
    mindMap: link.include_mindmap ? (() => { const r = get<{ tree_json: string }>("select tree_json from mind_maps where recording_id = ?", id); return r ? JSON.parse(r.tree_json) as unknown : null; })() : null,
    tasks: link.include_tasks ? all<{ text: string; speaker_id: string | null; due_on: string | null; done: number }>("select text, speaker_id, due_on, done from action_items where recording_id = ? order by created_at", id).map((t) => ({ ...t, done: !!t.done })) : [],
    audioPath: link.include_audio ? rec.audio_path : null,
  };
}
