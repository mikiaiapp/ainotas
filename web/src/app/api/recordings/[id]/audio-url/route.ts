import { HttpError, ownRecording, route } from "@/lib/core";
import { signMedia } from "@/lib/security";

// POST /api/recordings/:id/audio-url: a signed URL valid 1 hour, so the audio player needs no auth header.
export const POST = route<{ id: string }>(async (_req, { id }, user) => {
  const rec = ownRecording<{ id: string; audio_path: string | null }>(user, id, "id, audio_path");
  if (!rec.audio_path) throw new HttpError(404, "Not found");
  const { exp, sig } = signMedia(id);
  return { url: `/api/media/${id}?exp=${exp}&sig=${sig}`, expires_at: new Date(exp * 1000).toISOString() };
});
