// Mail for account links: central service (CENTRAL_EMAIL_URL + CENTRAL_EMAIL_KEY) -> SMTP (SMTP_*) -> test mode (logged, never returned by the API).
import nodemailer from "nodemailer";
import { appName } from "./config";

export type Mail = { to: string; subject: string; text: string; html: string };

export async function sendMail(m: Mail): Promise<void> {
  const app = appName();
  try {
    const url = process.env.CENTRAL_EMAIL_URL, key = process.env.CENTRAL_EMAIL_KEY;
    if (url && key) {
      const base = url.startsWith("http") ? url : `https://${url}`;
      const r = await fetch(`${base.replace(/\/+$/, "")}/send`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ to: m.to, subject: m.subject, text: m.text, html: m.html, key, fromName: app }),
      });
      console.log(`[ainotas] central mail to ${m.to}: ${r.ok ? "ok" : "ERROR " + r.status}`);
      return;
    }
    const host = process.env.SMTP_HOST;
    if (host) {
      const port = Number(process.env.SMTP_PORT || 587);
      const secure = process.env.SMTP_SECURE?.toLowerCase() === "true" || port === 465;
      const user = process.env.SMTP_USER;
      const tr = nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass: process.env.SMTP_PASS } : undefined, connectionTimeout: 20_000 });
      await tr.sendMail({ from: `"${app}" <${process.env.SMTP_FROM || user}>`, to: m.to, subject: m.subject, text: m.text, html: m.html });
      console.log(`[ainotas] SMTP mail to ${m.to}: ok`);
      return;
    }
    console.log(`[ainotas] Mail not configured (test mode) to ${m.to} | ${m.subject} | ${m.text}`);
  } catch (e) {
    console.error(`[ainotas] ERROR sending mail to ${m.to}: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`);
  }
}

// Texts shared by every app that follows the ContaMiki user standard.
export const verifyMail = (to: string, link: string, resend = false): Mail => {
  const app = appName();
  return {
    to, subject: `Verifica tu cuenta en ${app}${resend ? " (Reenvío)" : ""}`,
    text: `Haz click en este enlace para activar tu cuenta: ${link}`,
    html: resend
      ? `<p>Has solicitado reenviar el correo de validación.</p><p><a href="${link}">Activar cuenta ahora</a></p>`
      : `<p>Bienvenido a ${app}.</p><p>Para activar tu cuenta, haz clic aquí:</p><a href="${link}">${link}</a>`,
  };
};
export const resetMail = (to: string, link: string): Mail => ({
  to, subject: `Recuperación de Contraseña - ${appName()}`,
  text: `Usa este enlace para cambiar tu contraseña: ${link}`,
  html: `<p>Has solicitado recuperar tu contraseña.</p><p><a href="${link}">Haz clic aquí para resetearla</a></p><p>Este enlace expira en 1 hora.</p>`,
});
