import { z } from "zod";
import { body, limit, publicRoute } from "@/lib/core";
import { isAllowed, validEmail } from "@/lib/config";
import { byEmail, link, linkToken, MIN_PASSWORD } from "@/lib/auth";
import { newId, nowIso, run } from "@/lib/db";
import { sendMail, verifyMail } from "@/lib/mail";
import { hashPassword } from "@/lib/security";
import { HttpError } from "@/lib/core";

// Closed sign-up: only the addresses in ALLOWED_EMAILS can create an account. The answer is the same for an allowed,
// a not allowed and an already registered address, so the list cannot be probed.
export const POST = publicRoute(async (req) => {
  limit(req, "register", 10, 60_000);
  const { email: raw, password } = await body(req, z.object({ email: z.string().trim().max(120), password: z.string().min(1).max(200) }));
  const email = raw.toLowerCase();
  if (!validEmail(email)) throw new HttpError(400, "El usuario debe ser un email válido");
  if (password.length < MIN_PASSWORD) throw new HttpError(400, `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`);
  const done = { ok: true, message: "Si el correo está autorizado, recibirás un enlace para activar la cuenta." };
  if (!isAllowed(email) || byEmail(email)) return done;
  const t = linkToken();
  run("insert into users (id, email, password_hash, verify_hash, created_at) values (?, ?, ?, ?, ?)", newId(), email, hashPassword(password), t.hash, nowIso());
  void sendMail(verifyMail(email, link("verify", t.token)));
  return done;
});
