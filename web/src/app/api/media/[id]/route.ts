import { HttpError, limit, needId, publicRoute } from "@/lib/core";
import { get } from "@/lib/db";
import { serveAudio } from "@/lib/media";
import { verifyMedia } from "@/lib/security";

// GET /api/media/:id?exp=&sig=  (signed by the owner's request, no auth header; supports Range)
export const GET = publicRoute<{ id: string }>(async (req, { id }) => {
  limit(req, "media", 300, 60_000);
  needId(id);
  const u = new URL(req.url);
  if (!verifyMedia(id, u.searchParams.get("exp") ?? "", u.searchParams.get("sig") ?? "")) throw new HttpError(404, "Not found");
  const rec = get<{ audio_path: string | null }>("select audio_path from recordings where id = ?", id);
  if (!rec?.audio_path) throw new HttpError(404, "Not found");
  return serveAudio(rec.audio_path, req);
});
