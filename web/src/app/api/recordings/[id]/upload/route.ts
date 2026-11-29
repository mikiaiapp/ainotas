// Resumable upload, tiny protocol: HEAD returns Upload-Offset (bytes stored so far); PATCH must send the same
// Upload-Offset and appends the body. After a dropped connection the app asks HEAD and continues from there.
import { appendFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { AUDIO_DIR, run } from "@/lib/db";
import { HttpError, ownRecording, route, type User } from "@/lib/core";

type P = { id: string };
const MAX_CHUNK = 64 * 1024 * 1024;
const MAX_TOTAL = 2 * 1024 * 1024 * 1024;

function target(user: User, id: string) {
  const rec = ownRecording<{ id: string; status: string }>(user, id, "id, status");
  if (rec.status !== "uploading" && rec.status !== "failed") throw new HttpError(409, "Upload is closed");
  const path = join(AUDIO_DIR, `${id}.audio`);
  return { path, offset: existsSync(path) ? statSync(path).size : 0 };
}

export const HEAD = route<P>(async (_req, { id }, user) => {
  const { offset } = target(user, id);
  return new Response(null, { status: 200, headers: { "Upload-Offset": String(offset), "Cache-Control": "no-store" } });
});

export const PATCH = route<P>(async (req, { id }, user) => {
  const { path, offset } = target(user, id);
  if (Number(req.headers.get("upload-offset")) !== offset) throw new HttpError(409, `Offset mismatch, server has ${offset}`);
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_CHUNK) throw new HttpError(413, "Chunk too large");
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_CHUNK || offset + buf.length > MAX_TOTAL) throw new HttpError(413, "Invalid chunk size");
  appendFileSync(path, buf);
  run("update recordings set audio_path = ?, updated_at = datetime('now') where id = ?", path, id);
  return new Response(null, { status: 204, headers: { "Upload-Offset": String(offset + buf.length) } });
});
