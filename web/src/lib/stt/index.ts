// Speech-to-text providers. Each one is a small adapter returning the same shape, so the app can switch or compare them.
// All calls go out from YOUR server with YOUR key; audio bytes are uploaded to the provider (a NAS is not reachable from outside).
// Adding a provider = adding one entry to `providers` below.
import { spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ProviderCfg } from "../settings";

export type SttSegment = { start_ms: number; end_ms: number; speaker: string | null; text: string };
export type SttInput = { audioPath: string; language: string | null; cfg: ProviderCfg };

export type SttProvider = {
  id: string; name: string; notes: string;
  diarization: boolean;      // can it tell speakers apart?
  needsKey: boolean; needsBaseUrl: boolean;
  defaultModel: string; defaultBaseUrl?: string;
  transcribe: (i: SttInput) => Promise<SttSegment[]>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const need = (v: string | undefined, what: string) => { if (!v) throw new Error(`Falta ${what} en los ajustes del proveedor`); return v; };
async function check(res: Response, who: string) {
  if (!res.ok) throw new Error(`${who} respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

/** Some APIs cap uploads at ~25 MB. Re-encode to small mono audio with ffmpeg when it is installed. */
async function slim(path: string, maxBytes: number): Promise<{ path: string; done: () => Promise<void> }> {
  if (statSync(path).size <= maxBytes) return { path, done: async () => {} };
  const dir = await mkdtemp(join(tmpdir(), "notas-"));
  const out = join(dir, "slim.mp3");
  const ok = await new Promise<boolean>((resolve) => {
    const p = spawn("ffmpeg", ["-y", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", out], { stdio: "ignore" });
    p.on("error", () => resolve(false));
    p.on("close", (c) => resolve(c === 0));
  });
  if (!ok || statSync(out).size > maxBytes) {
    await rm(dir, { recursive: true, force: true });
    throw new Error("El audio es demasiado grande para este proveedor. Instala ffmpeg en el servidor (incluido en la imagen Docker) o usa otro proveedor.");
  }
  return { path: out, done: () => rm(dir, { recursive: true, force: true }) };
}

const fileBlob = (path: string) => new Blob([readFileSync(path)], { type: "audio/mpeg" });

// ----- shared shape of the OpenAI-style /audio/transcriptions endpoint (OpenAI, Groq, local servers) -----
type OaiSeg = { start: number; end: number; text: string; speaker?: string };
async function openAiStyle(base: string, key: string | undefined, model: string, i: SttInput, opts: { diarized?: boolean } = {}): Promise<SttSegment[]> {
  const s = await slim(i.audioPath, 24 * 1024 * 1024);
  try {
    const f = new FormData();
    f.append("file", fileBlob(s.path), basename(s.path).replace(/\.[^.]+$/, "") + ".mp3");
    f.append("model", model);
    if (i.language) f.append("language", i.language);
    f.append("response_format", opts.diarized ? "diarized_json" : "verbose_json");
    if (opts.diarized) f.append("chunking_strategy", "auto");
    const res = await check(await fetch(`${base.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", headers: key ? { authorization: `Bearer ${key}` } : {}, body: f }), "El proveedor");
    const j = (await res.json()) as { segments?: OaiSeg[]; text?: string };
    if (j.segments?.length) return j.segments.map((g) => ({ start_ms: Math.round(g.start * 1000), end_ms: Math.round(g.end * 1000), speaker: g.speaker ?? null, text: g.text.trim() })).filter((g) => g.text);
    return j.text ? [{ start_ms: 0, end_ms: 0, speaker: null, text: j.text.trim() }] : [];
  } finally { await s.done(); }
}

export const providers: Record<string, SttProvider> = {
  mock: {
    id: "mock", name: "Demo (sin clave)", notes: "Devuelve una conversación de ejemplo. Sirve para probar la instalación.",
    diarization: true, needsKey: false, needsBaseUrl: false, defaultModel: "demo",
    async transcribe() {
      await sleep(1200);
      const lines: [string, string][] = [
        ["A", "Buenos días. Hoy toca cerrar el plan del trimestre: lanzamiento, presupuesto y quién lleva cada parte."],
        ["B", "Propongo lanzar la versión beta el quince de enero, con diez clientes piloto."],
        ["A", "De acuerdo, pero necesitamos tener cerrado el flujo de grabación antes de Navidad."],
        ["C", "Yo me encargo de las pruebas con usuarios reales. Puedo tener un informe para el nueve de diciembre."],
        ["B", "El presupuesto de transcripción es la duda. Con el volumen previsto, el coste por minuto importa mucho."],
        ["A", "Prepara una comparativa de dos proveedores con un audio de diez minutos en español."],
        ["B", "Hecho. La tengo el viernes."],
      ];
      return lines.map(([speaker, text], n) => ({ start_ms: n * 15000, end_ms: n * 15000 + 12000, speaker, text }));
    },
  },

  assemblyai: {
    id: "assemblyai", name: "AssemblyAI", notes: "Diarización incluida. Sube el archivo y consulta hasta que termina.",
    diarization: true, needsKey: true, needsBaseUrl: false, defaultModel: "",
    async transcribe(i) {
      const key = need(i.cfg.apiKey, "la clave API");
      const H = { authorization: key };
      const up = await check(await fetch("https://api.assemblyai.com/v2/upload", { method: "POST", headers: { ...H, "content-type": "application/octet-stream" }, body: await readFile(i.audioPath) }), "AssemblyAI");
      const { upload_url } = (await up.json()) as { upload_url: string };
      const start = await check(await fetch("https://api.assemblyai.com/v2/transcript", {
        method: "POST", headers: { ...H, "content-type": "application/json" },
        body: JSON.stringify({ audio_url: upload_url, speaker_labels: true, ...(i.language ? { language_code: i.language } : { language_detection: true }), ...(i.cfg.model ? { speech_model: i.cfg.model } : {}) }),
      }), "AssemblyAI");
      const { id } = (await start.json()) as { id: string };
      for (let n = 0; n < 720; n++) {
        await sleep(5000);
        const r = (await (await check(await fetch(`https://api.assemblyai.com/v2/transcript/${id}`, { headers: H }), "AssemblyAI")).json()) as
          { status: string; error?: string; utterances?: { start: number; end: number; speaker: string; text: string }[] };
        if (r.status === "error") throw new Error(`AssemblyAI: ${r.error ?? "error"}`);
        if (r.status === "completed") return (r.utterances ?? []).map((u) => ({ start_ms: u.start, end_ms: u.end, speaker: u.speaker, text: u.text }));
      }
      throw new Error("AssemblyAI tardó demasiado");
    },
  },

  deepgram: {
    id: "deepgram", name: "Deepgram", notes: "Diarización incluida. Respuesta directa, sin esperas largas.",
    diarization: true, needsKey: true, needsBaseUrl: false, defaultModel: "nova-3",
    async transcribe(i) {
      const key = need(i.cfg.apiKey, "la clave API");
      const q = new URLSearchParams({ model: i.cfg.model || "nova-3", diarize: "true", utterances: "true", smart_format: "true", punctuate: "true" });
      if (i.language) q.set("language", i.language); else q.set("detect_language", "true");
      const res = await check(await fetch(`https://api.deepgram.com/v1/listen?${q}`, { method: "POST", headers: { authorization: `Token ${key}`, "content-type": "application/octet-stream" }, body: await readFile(i.audioPath) }), "Deepgram");
      const j = (await res.json()) as { results?: { utterances?: { start: number; end: number; speaker?: number; transcript: string }[] } };
      return (j.results?.utterances ?? []).map((u) => ({ start_ms: Math.round(u.start * 1000), end_ms: Math.round(u.end * 1000), speaker: u.speaker === undefined ? null : String(u.speaker), text: u.transcript }));
    },
  },

  openai: {
    id: "openai", name: "OpenAI", notes: "Modelo gpt-4o-transcribe-diarize separa hablantes; whisper-1 y gpt-4o-transcribe no. Comprime con ffmpeg si pasa de 25 MB.",
    diarization: true, needsKey: true, needsBaseUrl: false, defaultModel: "gpt-4o-transcribe-diarize",
    async transcribe(i) {
      const model = i.cfg.model || "gpt-4o-transcribe-diarize";
      return openAiStyle("https://api.openai.com/v1", need(i.cfg.apiKey, "la clave API"), model, i, { diarized: model.includes("diarize") });
    },
  },

  groq: {
    id: "groq", name: "Groq (Whisper)", notes: "Muy rápido y barato. No separa hablantes: las tareas por persona se degradan.",
    diarization: false, needsKey: true, needsBaseUrl: false, defaultModel: "whisper-large-v3-turbo",
    async transcribe(i) {
      return openAiStyle("https://api.groq.com/openai/v1", need(i.cfg.apiKey, "la clave API"), i.cfg.model || "whisper-large-v3-turbo", i);
    },
  },

  elevenlabs: {
    id: "elevenlabs", name: "ElevenLabs Scribe", notes: "Diarización incluida, buena en muchos idiomas.",
    diarization: true, needsKey: true, needsBaseUrl: false, defaultModel: "scribe_v1",
    async transcribe(i) {
      const key = need(i.cfg.apiKey, "la clave API");
      const f = new FormData();
      f.append("file", new Blob([await readFile(i.audioPath)]), "audio");
      f.append("model_id", i.cfg.model || "scribe_v1");
      f.append("diarize", "true");
      f.append("timestamps_granularity", "word");
      if (i.language) f.append("language_code", i.language);
      const res = await check(await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: f }), "ElevenLabs");
      const j = (await res.json()) as { words?: { text: string; start: number; end: number; type: string; speaker_id?: string }[] };
      const out: SttSegment[] = [];
      for (const w of j.words ?? []) {
        if (w.type === "audio_event") continue;
        const sp = w.speaker_id ?? null, last = out[out.length - 1];
        if (last && last.speaker === sp && w.start * 1000 - last.end_ms < 1500) { last.text += w.type === "spacing" ? w.text : w.text; last.end_ms = Math.round(w.end * 1000); }
        else if (w.type === "word") out.push({ start_ms: Math.round(w.start * 1000), end_ms: Math.round(w.end * 1000), speaker: sp, text: w.text });
      }
      return out.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() })).filter((s) => s.text);
    },
  },

  openai_compatible: {
    id: "openai_compatible", name: "Servidor propio (compatible OpenAI)", notes: "Whisper en tu NAS o red local: faster-whisper-server, whisper.cpp server, LocalAI... Indica la URL base (hasta /v1). Sin diarización salvo que el servidor la ofrezca.",
    diarization: false, needsKey: false, needsBaseUrl: true, defaultModel: "whisper-1", defaultBaseUrl: "http://localhost:8000/v1",
    async transcribe(i) {
      return openAiStyle(need(i.cfg.baseUrl, "la URL base"), i.cfg.apiKey, i.cfg.model || "whisper-1", i);
    },
  },
};

export const sttList = () => Object.values(providers);
export const isSttProvider = (id: string) => id in providers;
