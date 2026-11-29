// Data layer against the AiNotas server. Hooks re-fetch when `invalidate()` is called and poll while something is processing.
import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, api, currentSession, invalidate, rawFetch, useSnap } from "./client";
import type {
  ChatMessage, Recording, RecordingListItem, Run, SettingsData, ShareOptions, ShareStatus, SummarySection, Template,
} from "./types";

// ---------- tiny remote-data hook ----------
type Remote<T> = { data: T | undefined; error: string | null; loading: boolean; reload: () => void };
function useRemote<T>(fetcher: () => Promise<T>, deps: unknown[], pollMs?: (v: T) => number | null): Remote<T> {
  const { version } = useSnap();
  const [state, setState] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({ data: undefined, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      try {
        const v = await fetcher();
        if (!alive) return;
        setState({ data: v, error: null, loading: false });
        const ms = pollMs?.(v);
        if (ms) timer = setTimeout(go, ms);
      } catch (e) {
        if (!alive) return;
        setState((s) => ({ ...s, error: e instanceof Error ? e.message : "Error", loading: false }));
      }
    };
    void go();
    return () => { alive = false; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

// ---------- mapping server -> app shapes ----------
type D = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function parseSummary(md: string | undefined | null): SummarySection[] {
  if (!md) return [];
  const out: SummarySection[] = [];
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) out.push({ heading: line.slice(3).trim(), bullets: [] });
    else if (line.startsWith("- ") && out.length) out[out.length - 1].bullets.push(line.slice(2).trim());
  }
  return out;
}

const toRun = (r: D): Run => ({ id: r.id, provider: r.provider, model: r.model, status: r.status, error: r.error, elapsedMs: r.elapsed_ms, segmentCount: r.segment_count, createdAt: r.created_at });

function toRecording(d: D): Recording {
  const r = d.recording;
  return {
    id: r.id, title: r.title, startedAt: r.started_at, durationS: r.duration_s, status: r.status, failureReason: r.failure_reason,
    templateId: r.template_id, currentRunId: r.current_run_id, language: r.language,
    speakers: (d.speakers ?? []).map((s: D) => ({ id: s.id, label: s.label, displayName: s.display_name ?? undefined })),
    segments: (d.segments ?? []).map((g: D) => ({ id: g.id, seq: g.seq, startMs: g.start_ms, endMs: g.end_ms, speakerId: g.speaker_id, text: g.text })),
    summary: parseSummary(d.summary?.content_md),
    keyIdeas: (d.key_ideas ?? []).map((k: D) => ({ text: k.text, startMs: k.start_ms })),
    mindMap: d.mind_map ?? null,
    tasks: (d.tasks ?? []).map((t: D) => ({ id: t.id, speakerId: t.speaker_id, text: t.text, dueOn: t.due_on, done: !!t.done, startMs: t.start_ms })),
    chat: (d.chat ?? []).map((m: D): ChatMessage => ({ id: m.id, role: m.role, content: m.content, citations: (m.citations ?? []).map((c: D) => ({ segmentId: c.segment_id, startMs: c.start_ms })) })),
    chatThreadId: d.chat_thread_id ?? null,
    runs: (d.runs ?? []).map(toRun),
  };
}

// ---------- reads ----------
export const useRecordings = (q: string): Remote<RecordingListItem[]> =>
  useRemote(async () => {
    const d = await api<{ recordings: D[] }>("GET", `/api/recordings${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
    return d.recordings.map((r) => ({ id: r.id, title: r.title, startedAt: r.started_at, durationS: r.duration_s, status: r.status }));
  }, [q], (list) => (list.some((r) => r.status === "processing" || r.status === "uploading") ? 4000 : null));

export const useRecording = (id: string): Remote<Recording> =>
  useRemote(async () => toRecording(await api<D>("GET", `/api/recordings/${id}`)), [id],
    (r) => (r.status === "processing" || r.status === "uploaded" || r.runs.some((x) => x.status === "queued" || x.status === "running") ? 3000 : null));

export const useTemplates = (): Remote<Template[]> =>
  useRemote(async () => (await api<{ templates: D[] }>("GET", "/api/templates")).templates.map((t) => ({ id: t.id, name: t.name, category: t.category, isBuiltin: !!t.is_builtin })), []);

export const useSettings = (): Remote<SettingsData> => useRemote(() => api<SettingsData>("GET", "/api/settings"), []);

export const useShareStatus = (recordingId: string): Remote<ShareStatus | null> =>
  useRemote(async () => {
    const d = (await api<{ share: D | null }>("GET", `/api/recordings/${recordingId}/share`)).share;
    return d ? { id: d.id, expiresAt: d.expires_at, createdAt: d.created_at, options: { summary: !!d.include_summary, transcript: !!d.include_transcript, mindmap: !!d.include_mindmap, tasks: !!d.include_tasks, audio: !!d.include_audio } } : null;
  }, [recordingId]);

/** Absolute, signed (1 h) URL for the audio player; null while loading or when the recording has no audio. */
export function useAudioUrl(recordingId: string, enabled: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!enabled) return;
    (async () => {
      try {
        const d = await api<{ url: string }>("POST", `/api/recordings/${recordingId}/audio-url`);
        if (alive) setUrl(`${currentSession()?.url ?? ""}${d.url}`);
      } catch { if (alive) setUrl(null); }
    })();
    return () => { alive = false; };
  }, [recordingId, enabled]);
  return url;
}

export const useRunTranscript = (recordingId: string, runId: string | null) =>
  useRemote(async () => {
    if (!runId) return null;
    const d = await api<D>("GET", `/api/recordings/${recordingId}/runs/${runId}`);
    return {
      run: toRun(d.run),
      speakers: (d.speakers ?? []).map((s: D) => ({ id: s.id, label: s.label, displayName: s.display_name ?? undefined })),
      segments: (d.segments ?? []).map((g: D) => ({ id: g.id, seq: g.seq, startMs: g.start_ms, endMs: g.end_ms, speakerId: g.speaker_id, text: g.text })),
    };
  }, [recordingId, runId]);

// ---------- writes ----------
const done = async <T,>(p: Promise<T>) => { const r = await p; invalidate(); return r; };

export const renameRecording = (id: string, title: string) => done(api("PATCH", `/api/recordings/${id}`, { title }));
export const deleteRecording = (id: string) => done(api("DELETE", `/api/recordings/${id}`));
export const renameSpeaker = (speakerId: string, displayName: string) => done(api("PATCH", `/api/speakers/${speakerId}`, { display_name: displayName }));
export const setTaskDone = (taskId: string, doneFlag: boolean) => done(api("PATCH", `/api/action-items/${taskId}`, { done: doneFlag }));
export const resummarize = (recordingId: string, templateId: string) => done(api("POST", `/api/recordings/${recordingId}/summarize`, { template_id: templateId }));
export const retryProcessing = (recordingId: string) => done(api("POST", `/api/recordings/${recordingId}/complete`, {}));
export const startRun = (recordingId: string, provider: string, use = false) => done(api<{ run_id: string }>("POST", `/api/recordings/${recordingId}/transcribe`, { provider, use }));
export const useRun = (recordingId: string, runId: string) => done(api("POST", `/api/recordings/${recordingId}/runs/${runId}`));
export const createTemplate = (name: string, prompt: string) => done(api("POST", "/api/templates", { name, prompt }));

export async function ask(recordingId: string, question: string, threadId: string | null) {
  const r = await api<D>("POST", `/api/recordings/${recordingId}/ask`, { question, ...(threadId ? { thread_id: threadId } : {}) });
  invalidate();
  return r;
}

export async function createShare(recordingId: string, o: ShareOptions): Promise<{ id: string; url: string }> {
  const r = await api<{ id: string; url: string }>("POST", `/api/recordings/${recordingId}/share`, {
    include_summary: o.summary, include_transcript: o.transcript, include_mindmap: o.mindmap, include_tasks: o.tasks, include_audio: o.audio, expires_in: o.expires,
  });
  invalidate();
  return r;
}
export const revokeShare = (shareId: string) => done(api("PATCH", `/api/shares/${shareId}`, { revoke: true }));

export type SettingsPatch = {
  stt_provider?: string; llm_provider?: string; default_stt_provider?: string; default_llm_provider?: string;
  stt?: Record<string, { apiKey?: string | null; baseUrl?: string; model?: string }>;
  llm?: Record<string, { apiKey?: string | null; baseUrl?: string; model?: string }>;
};
export const saveSettings = (patch: SettingsPatch) => done(api("PUT", "/api/settings", patch));
export const changePassword = (current: string, next: string) => api("PATCH", "/api/me", { current, next });

// ---------- upload (resumable, chunked) ----------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function serverOffset(id: string): Promise<number> {
  const res = await rawFetch(`/api/recordings/${id}/upload`, { method: "HEAD" });
  if (!res.ok) throw new ApiError(res.status, "No se pudo continuar la subida.");
  return Number(res.headers.get("upload-offset") ?? 0);
}

/** Uploads a local audio file to the server in chunks, resuming after drops, then starts processing. Returns the recording id. */
export async function uploadAudio(source: { uri: string; durationS?: number }, onProgress?: (fraction: number) => void): Promise<string> {
  const created = await api<{ id: string }>("POST", "/api/recordings", {});
  const id = created.id;
  const blob = await (await fetch(source.uri)).blob();
  const total = blob.size;
  if (!total) throw new ApiError(0, "El archivo de audio está vacío.");
  const CHUNK = 2 * 1024 * 1024;
  let offset = await serverOffset(id);
  let fails = 0;
  while (offset < total) {
    const end = Math.min(offset + CHUNK, total);
    try {
      const res = await rawFetch(`/api/recordings/${id}/upload`, { method: "PATCH", headers: { "Upload-Offset": String(offset) }, body: blob.slice(offset, end) });
      if (!res.ok) throw new ApiError(res.status, "Falló la subida de un trozo.");
      offset = end; fails = 0; onProgress?.(offset / total);
    } catch (e) {
      if (++fails > 4) throw e instanceof Error ? e : new ApiError(0, "Falló la subida.");
      await sleep(800 * fails);
      offset = await serverOffset(id); // resync with what the server really has
    }
  }
  await api("POST", `/api/recordings/${id}/complete`, source.durationS ? { duration_s: Math.max(1, Math.round(source.durationS)) } : {});
  invalidate();
  return id;
}

// ---------- watch remote preview (local state, mirrors the phone) ----------
let watch: "idle" | "recording" | "paused" = "idle";
const wl = new Set<() => void>();
export const useWatchState = () => useSyncExternalStore((cb) => { wl.add(cb); return () => { wl.delete(cb); }; }, () => watch, () => watch);
export const setWatchState = (w: typeof watch) => { watch = w; wl.forEach((l) => l()); };
