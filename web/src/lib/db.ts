// SQLite (node:sqlite, built into Node 24) + files on disk. One data folder = the whole install: back it up and you are safe.
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), "data");
export const AUDIO_DIR = join(DATA_DIR, "audio");

const SCHEMA = `
create table if not exists settings (key text primary key, value text not null);

create table if not exists users (
  id text primary key, email text not null unique collate nocase, password_hash text not null,
  verified integer not null default 0, verify_hash text,
  reset_hash text, reset_expires text,
  totp_secret text, totp_enabled integer not null default 0, totp_step integer not null default 0,
  failed_count integer not null default 0, locked_until text,
  disabled integer not null default 0, created_at text not null);

create table if not exists sessions (
  token_hash text primary key, user_id text not null references users(id) on delete cascade,
  created_at text not null, last_used_at text not null, expires_at text not null);
create index if not exists sessions_user on sessions(user_id);

create table if not exists passkeys (
  id text primary key, user_id text not null references users(id) on delete cascade, public_key text not null, counter integer not null default 0,
  transports text, device_type text, backed_up integer not null default 0, name text not null, created_at text not null, last_used text);
create index if not exists passkeys_user on passkeys(user_id);

create table if not exists templates (
  id text primary key, user_id text references users(id) on delete cascade, name text not null, category text not null default 'general',
  prompt text not null, is_builtin integer not null default 0, created_at text not null);

create table if not exists recordings (
  id text primary key, user_id text not null references users(id) on delete cascade, title text not null, started_at text not null, duration_s integer, audio_path text,
  language text, status text not null check (status in ('recording','uploading','uploaded','processing','ready','failed')),
  failure_reason text, template_id text references templates(id) on delete set null, current_run_id text,
  created_at text not null, updated_at text not null);
create index if not exists recordings_user on recordings(user_id, started_at desc);

create table if not exists transcription_runs (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  provider text not null, model text, status text not null check (status in ('queued','running','done','failed')),
  error text, elapsed_ms integer, segment_count integer, created_at text not null);
create index if not exists runs_rec on transcription_runs(recording_id);

create table if not exists speakers (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  run_id text not null references transcription_runs(id) on delete cascade,
  label text not null, display_name text, unique (run_id, label));
create index if not exists speakers_rec on speakers(recording_id);

create table if not exists transcript_segments (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  run_id text not null references transcription_runs(id) on delete cascade,
  seq integer not null, start_ms integer not null, end_ms integer not null,
  speaker_id text references speakers(id) on delete set null, text text not null, unique (run_id, seq));
create index if not exists seg_run on transcript_segments(run_id, start_ms);
create virtual table if not exists segments_fts using fts5(text, tokenize = 'unicode61 remove_diacritics 2');

create table if not exists summaries (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  template_id text, content_md text not null, is_current integer not null default 1, model text, created_at text not null);
create index if not exists summaries_rec on summaries(recording_id);

create table if not exists key_ideas (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  text text not null, start_ms integer, position integer not null default 0);
create index if not exists ideas_rec on key_ideas(recording_id, position);

create table if not exists mind_maps (
  recording_id text primary key references recordings(id) on delete cascade, tree_json text not null, updated_at text not null);

create table if not exists action_items (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  speaker_id text references speakers(id) on delete set null, text text not null, due_on text,
  done integer not null default 0, start_ms integer, created_at text not null);
create index if not exists tasks_rec on action_items(recording_id);

create table if not exists chat_threads (id text primary key, recording_id text not null references recordings(id) on delete cascade, created_at text not null);
create table if not exists chat_messages (
  id text primary key, thread_id text not null references chat_threads(id) on delete cascade,
  role text not null check (role in ('user','assistant')), content text not null, citations text not null default '[]', created_at text not null);
create index if not exists msgs_thread on chat_messages(thread_id, created_at);

create table if not exists share_links (
  id text primary key, recording_id text not null references recordings(id) on delete cascade,
  token_hash text not null unique,
  include_summary integer not null default 1, include_transcript integer not null default 1, include_mindmap integer not null default 1,
  include_tasks integer not null default 1, include_audio integer not null default 0,
  expires_at text, revoked_at text, created_at text not null);
create index if not exists shares_rec on share_links(recording_id);

create table if not exists jobs (
  id text primary key, kind text not null check (kind in ('transcribe','notes')), recording_id text not null,
  payload text not null default '{}', status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts integer not null default 0, run_at text not null, error text, created_at text not null);
create index if not exists jobs_due on jobs(status, run_at);
`;

const BUILTIN_TEMPLATES: [string, string, string][] = [
  ["Reunión general", "general", "Resume la reunión: un resumen breve, las decisiones tomadas y los próximos pasos."],
  ["Solo tareas", "tareas", "Centra el resumen en quién hace qué y para cuándo. Pocas frases, muchas acciones concretas."],
  ["Entrevista", "entrevista", "Resume la entrevista: preguntas principales, respuestas clave y citas relevantes."],
  ["Clase", "estudio", "Resume la clase: conceptos, definiciones, ejemplos y dudas planteadas."],
];

const g = globalThis as unknown as { __notasDb?: DatabaseSync };

function open(): DatabaseSync {
  mkdirSync(AUDIO_DIR, { recursive: true });
  const d = new DatabaseSync(join(DATA_DIR, "app.db"));
  d.exec("pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000; pragma synchronous = normal;");
  d.exec(SCHEMA);
  const n = d.prepare("select count(*) as c from templates where is_builtin = 1").get() as { c: number };
  if (n.c === 0) {
    const ins = d.prepare("insert into templates (id, name, category, prompt, is_builtin, created_at) values (?, ?, ?, ?, 1, ?)");
    for (const [name, cat, prompt] of BUILTIN_TEMPLATES) ins.run(randomUUID(), name, cat, prompt, new Date().toISOString());
  }
  return d;
}

export const db = (): DatabaseSync => (g.__notasDb ??= open());
export const all = <T = Record<string, unknown>>(sql: string, ...p: SQLInputValue[]) => db().prepare(sql).all(...p) as unknown as T[];
export const get = <T = Record<string, unknown>>(sql: string, ...p: SQLInputValue[]) => db().prepare(sql).get(...p) as unknown as T | undefined;
export const run = (sql: string, ...p: SQLInputValue[]) => db().prepare(sql).run(...p);
export function tx<T>(fn: () => T): T {
  db().exec("begin immediate");
  try { const r = fn(); db().exec("commit"); return r; } catch (e) { db().exec("rollback"); throw e; }
}
export const newId = () => randomUUID();
export const nowIso = () => new Date().toISOString();

/** Turn free text into a safe FTS5 query: every word is a prefix match, all words required. */
export function ftsQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8);
  return words?.length ? words.map((w) => `"${w}"*`).join(" ") : null;
}

export function deleteSegmentsFts(where: "recording_id" | "run_id", id: string) {
  run(`delete from segments_fts where rowid in (select rowid from transcript_segments where ${where} = ?)`, id);
}
