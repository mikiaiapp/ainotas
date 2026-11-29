import { z } from "zod";
import { body, limit, publicRoute } from "@/lib/core";
import { byEmail, link, linkToken } from "@/lib/auth";
import { run } from "@/lib/db";
import { resetMail, sendMail } from "@/lib/mail";

// Always answers success: it never reveals whether the account exists. The link lasts 1 hour.
export const POST = publicRoute(async (req) => {
  limit(req, "forgot", 5, 60_000);
  const { email } = await body(req, z.object({ email: z.string().trim().max(120) }));
  const u = byEmail(email);
  if (u && !u.disabled) {
    const t = linkToken();
    run("update users set reset_hash = ?, reset_expires = ? where id = ?", t.hash, new Date(Date.now() + 3_600_000).toISOString(), u.id);
    void sendMail(resetMail(u.email, link("reset", t.token)));
  }
  return { ok: true, message: "Si la cuenta existe, recibirás un enlace para cambiar la contraseña." };
});
