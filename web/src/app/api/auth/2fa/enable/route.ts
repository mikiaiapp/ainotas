import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { assertNotLocked, byId, cleared, failed, startSession } from "@/lib/auth";
import { run } from "@/lib/db";
import { decrypt } from "@/lib/security";
import { openTicket } from "@/lib/tickets";
import { checkCode } from "@/lib/totp";

// Confirms the authenticator with its first code, turns the second factor on and signs in.
export const POST = publicRoute(async (req) => {
  limit(req, "2faenable", 10, 60_000);
  const { ticket, code } = await body(req, z.object({ ticket: z.string().max(500), code: z.string().min(6).max(10) }));
  const id = openTicket(ticket, "setup");
  const u = id ? byId(id) : undefined;
  if (!u || u.disabled || !u.verified || u.totp_enabled || !u.totp_secret) throw new HttpError(401, "Sesión de acceso caducada. Vuelve a empezar.");
  assertNotLocked(u);
  const step = checkCode(decrypt(u.totp_secret), code, 0);
  if (step === null) { failed(u); throw new HttpError(401, "Código incorrecto"); }
  run("update users set totp_enabled = 1, totp_step = ? where id = ?", step, u.id);
  cleared(u);
  return startSession(u);
});
