// Short-lived signed tickets for the steps between password and session (second factor, 2FA set-up). Signed with JWT_SECRET.
import { createHmac, timingSafeEqual } from "node:crypto";
import { jwtSecret } from "./config";

type Purpose = "2fa" | "setup";
const sign = (p: string) => createHmac("sha256", jwtSecret()).update(p).digest("base64url");

export function makeTicket(userId: string, purpose: Purpose, ttlS = 300): string {
  const p = Buffer.from(JSON.stringify({ u: userId, p: purpose, e: Math.floor(Date.now() / 1000) + ttlS })).toString("base64url");
  return `${p}.${sign(p)}`;
}
export function openTicket(ticket: string, purpose: Purpose): string | null {
  const [p, s] = ticket.split(".");
  if (!p || !s) return null;
  const a = Buffer.from(s), b = Buffer.from(sign(p));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(p, "base64url").toString()) as { u: string; p: Purpose; e: number };
    return d.p === purpose && d.e > Date.now() / 1000 ? d.u : null;
  } catch { return null; }
}
