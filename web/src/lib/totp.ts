// TOTP (RFC 6238, SHA-1, 6 digits, 30 s) with Node's crypto only. Compatible with Google Authenticator, Authy, 1Password.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const newSecret = () => {
  const b = randomBytes(20); let bits = "", out = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
};
const decode = (s: string) => {
  let bits = ""; for (const c of s.replace(/=+$/, "")) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
};
export function codeAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", decode(secret)).update(msg).digest(); const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** Accepts ±1 step of clock drift. Returns the matched step (so a used code cannot be replayed) or null. */
export function checkCode(secret: string, code: string, lastStep: number): number | null {
  const given = Buffer.from(code.replace(/\s/g, ""));
  const now = Math.floor(Date.now() / 30_000);
  for (const step of [now, now - 1, now + 1]) {
    const want = Buffer.from(codeAt(secret, step));
    if (step > lastStep && given.length === want.length && timingSafeEqual(given, want)) return step;
  }
  return null;
}
export const otpauthUri = (app: string, email: string, secret: string) =>
  `otpauth://totp/${encodeURIComponent(`${app} (${email})`)}?secret=${secret}&issuer=${encodeURIComponent(app)}`;
