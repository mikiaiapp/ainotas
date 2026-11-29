import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { appName } from "@/lib/config";
import { byId } from "@/lib/auth";
import { run } from "@/lib/db";
import { encrypt } from "@/lib/security";
import { openTicket } from "@/lib/tickets";
import { newSecret, otpauthUri } from "@/lib/totp";

// Authenticator set-up (first sign-in). Returns the secret and the otpauth:// address to scan or open. Calling it again replaces
// the pending secret, but never one that is already active.
export const POST = publicRoute(async (req) => {
  limit(req, "2fasetup", 10, 60_000);
  const { ticket } = await body(req, z.object({ ticket: z.string().max(500) }));
  const id = openTicket(ticket, "setup");
  const u = id ? byId(id) : undefined;
  if (!u || u.disabled || !u.verified) throw new HttpError(401, "Sesión de acceso caducada. Vuelve a empezar.");
  if (u.totp_enabled) throw new HttpError(409, "El código del autenticador ya está activado.");
  const secret = newSecret();
  run("update users set totp_secret = ? where id = ?", encrypt(secret), u.id);
  return { secret, otpauth: otpauthUri(appName(), u.email, secret) };
});
