import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { allow, verifyPassword } from "@/lib/security";
import { assertNotLocked, byEmail, cleared, failed } from "@/lib/auth";
import { makeTicket } from "@/lib/tickets";

const FAKE = "scrypt$00000000000000000000000000000000$" + "0".repeat(128); // similar timing when the account does not exist

// Step 1: e-mail + password. Never returns a session: the second factor is mandatory.
//   -> { requires2fa, ticket }          the account has its authenticator app set up
//   -> { requires2faSetup, ticket }     first sign-in: set the authenticator up (then /api/auth/2fa/enable returns the session)
export const POST = publicRoute(async (req) => {
  limit(req, "login", 10, 60_000);
  const { email, password } = await body(req, z.object({ email: z.string().trim().max(120), password: z.string().min(1).max(200) }));
  if (!allow(`loginmail:${email.toLowerCase()}`, 12, 60_000)) throw new HttpError(429, "Demasiados intentos. Espera un minuto.");
  const u = byEmail(email);
  if (u) assertNotLocked(u);
  const ok = verifyPassword(password, u?.password_hash ?? FAKE);
  if (!u || !ok || u.disabled) { if (u && !ok) failed(u); throw new HttpError(401, "Credenciales inválidas"); }
  if (!u.verified) throw new HttpError(403, "Cuenta no verificada. Revisa tu email.");
  cleared(u);
  return u.totp_enabled ? { requires2fa: true, ticket: makeTicket(u.id, "2fa") } : { requires2faSetup: true, ticket: makeTicket(u.id, "setup") };
});
