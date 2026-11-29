import { z } from "zod";
import { body, HttpError, ownRecording, route } from "@/lib/core";
import { get, newId, nowIso, run, tx } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/security";

const Input = z.object({
  include_summary: z.boolean().default(true), include_transcript: z.boolean().default(true), include_mindmap: z.boolean().default(true),
  include_tasks: z.boolean().default(true), include_audio: z.boolean().default(false),
  expires_in: z.enum(["never", "24h", "7d", "30d"]).default("7d"),
});
const HOURS = { never: 0, "24h": 24, "7d": 168, "30d": 720 } as const;

// GET: is there an active link? (The URL itself cannot be recovered: only its hash is stored. Create a new link to get a URL.)
export const GET = route<{ id: string }>(async (_req, { id }, user) => {
  ownRecording(user, id);
  const s = get(`select id, include_summary, include_transcript, include_mindmap, include_tasks, include_audio, expires_at, created_at from share_links
                 where recording_id = ? and revoked_at is null and (expires_at is null or expires_at > ?) order by created_at desc limit 1`, id, nowIso());
  return { share: s ?? null };
});

// POST /api/recordings/:id/share: the token is returned ONCE; only its hash is stored. Sharing needs a public APP_URL.
export const POST = route<{ id: string }>(async (req, { id }, user) => {
  const rec = ownRecording<{ id: string; status: string }>(user, id, "id, status");
  const i = await body(req, Input);
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new HttpError(409, "Set APP_URL (the public address of this server) to create share links");
  if (rec.status !== "ready") throw new HttpError(409, "Recording is not ready");
  const token = randomToken(), linkId = newId(), h = HOURS[i.expires_in];
  tx(() => {
    run("update share_links set revoked_at = ? where recording_id = ? and revoked_at is null", nowIso(), id);
    run(`insert into share_links (id, recording_id, token_hash, include_summary, include_transcript, include_mindmap, include_tasks, include_audio, expires_at, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, linkId, id, sha256(token), +i.include_summary, +i.include_transcript, +i.include_mindmap, +i.include_tasks, +i.include_audio,
      h ? new Date(Date.now() + h * 3600_000).toISOString() : null, nowIso());
  });
  return { id: linkId, url: `${appUrl.replace(/\/$/, "")}/s/${token}` };
});
