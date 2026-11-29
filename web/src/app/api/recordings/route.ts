import { z } from "zod";
import { all, ftsQuery, newId, nowIso, run } from "@/lib/db";
import { body, route } from "@/lib/core";

const Create = z.object({ title: z.string().max(120).optional(), language: z.string().max(10).nullable().optional(), template_id: z.string().uuid().nullable().optional() });

// POST /api/recordings: create the row (owned by you); the app then uploads audio in chunks.
export const POST = route(async (req, _p, user) => {
  const i = await body(req, Create);
  const id = newId(), now = nowIso();
  run("insert into recordings (id, user_id, title, started_at, language, status, template_id, created_at, updated_at) values (?, ?, ?, ?, ?, 'uploading', ?, ?, ?)",
    id, user.id, i.title ?? "Nueva grabación", now, i.language ?? null, i.template_id ?? null, now, now);
  return { id, upload: { path: `/api/recordings/${id}/upload`, protocol: "HEAD gives Upload-Offset; PATCH with Upload-Offset appends bytes" } };
});

// GET /api/recordings?q=: YOUR recordings, optionally searching titles and transcript text.
export const GET = route(async (req, _p, user) => {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  const cols = "id, title, started_at, duration_s, status";
  if (!q) return { recordings: all(`select ${cols} from recordings where user_id = ? order by started_at desc limit 200`, user.id) };
  const fts = ftsQuery(q);
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const rows = fts
    ? all(`select ${cols} from recordings where user_id = ? and (title like ? escape '\\' or id in (
         select g.recording_id from segments_fts f join transcript_segments g on g.rowid = f.rowid where segments_fts match ?))
         order by started_at desc limit 200`, user.id, like, fts)
    : all(`select ${cols} from recordings where user_id = ? and title like ? escape '\\' order by started_at desc limit 200`, user.id, like);
  return { recordings: rows };
});
