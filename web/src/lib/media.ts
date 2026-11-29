// Serve an audio file from disk with HTTP Range support (needed for seeking in players).
import { spawnSync } from "node:child_process";
import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";

/** Length in whole seconds via ffprobe, or null when ffprobe is missing or cannot read the file. */
export function probeDuration(path: string): number | null {
  try {
    const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path], { timeout: 15000, encoding: "utf8" });
    const s = Math.round(parseFloat(r.stdout ?? ""));
    return Number.isFinite(s) && s > 0 ? s : null;
  } catch { return null; }
}

export function serveAudio(path: string, req: Request): Response {
  const size = statSync(path).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  const headers: Record<string, string> = { "accept-ranges": "bytes", "content-type": "audio/mp4", "cache-control": "private, max-age=0" };
  if (!m || (!m[1] && !m[2])) {
    return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, { status: 200, headers: { ...headers, "content-length": String(size) } });
  }
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  let end = m[1] && m[2] ? Number(m[2]) : size - 1;
  end = Math.min(end, size - 1);
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  start = Math.max(0, start);
  return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, {
    status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
  });
}
