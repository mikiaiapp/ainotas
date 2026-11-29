import { z } from "zod";
import { body, limit, publicRoute } from "@/lib/core";
import { byEmail, link, linkToken } from "@/lib/auth";
import { run } from "@/lib/db";
import { sendMail, verifyMail } from "@/lib/mail";

export const POST = publicRoute(async (req) => {
  limit(req, "resend", 5, 60_000);
  const { email } = await body(req, z.object({ email: z.string().trim().max(120) }));
  const u = byEmail(email);
  if (u && !u.verified && !u.disabled) {
    const t = linkToken();
    run("update users set verify_hash = ? where id = ?", t.hash, u.id);
    void sendMail(verifyMail(u.email, link("verify", t.token), true));
  }
  return { ok: true, message: "Si la cuenta existe y no está verificada, recibirás un enlace nuevo." };
});
