import { HttpError, limit, publicRoute } from "@/lib/core";
import { serveAudio } from "@/lib/media";
import { loadShare } from "@/lib/share";

// GET /api/s/:token/audio: only if the link includes audio. Supports Range.
export const GET = publicRoute<{ token: string }>(async (req, { token }) => {
  limit(req, "share", 120, 60_000);
  const share = loadShare(token);
  if (!share?.audioPath) throw new HttpError(404, "Not found");
  return serveAudio(share.audioPath, req);
});
