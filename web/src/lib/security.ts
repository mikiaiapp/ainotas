// Crypto helpers: secrets at rest, password hashing, signed media URLs, rate limiting.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./db";

let cachedKey: Buffer | null = null;
/** Master key: APP_SECRET if set, otherwise a random key generated once and kept in the data folder. */
function masterKey(): Buffer {
  if (cachedKey) return cachedKey;
  if (process.env.APP_SECRET) return (cachedKey = createHash("sha256").update(process.env.APP_SECRET).digest());
  const file = join(DATA_DIR, ".secret");
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return (cachedKey = createHash("sha256").update(readFileSync(file, "utf8").trim()).digest());
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", masterKey(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "enc:v1:" + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}
export function decrypt(blob: string): string {
  if (!blob.startsWith("enc:v1:")) throw new Error("not encrypted");
  const raw = Buffer.from(blob.slice(7), "base64");
  const d = createDecipheriv("aes-256-gcm", masterKey(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${scryptSync(pw, salt, 64).toString("hex")}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const a = scryptSync(pw, Buffer.from(salt, "hex"), 64), b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Signed, expiring media URL parameters (so the audio player needs no auth header). */
export function signMedia(id: string, ttlS = 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlS;
  return { exp, sig: createHmac("sha256", masterKey()).update(`${id}.${exp}`).digest("base64url") };
}
export function verifyMedia(id: string, exp: string, sig: string): boolean {
  const e = Number(exp);
  if (!Number.isFinite(e) || e < Date.now() / 1000) return false;
  return safeEqual(sig, createHmac("sha256", masterKey()).update(`${id}.${e}`).digest("base64url"));
}

const g = globalThis as unknown as { __notasHits?: Map<string, number[]> };
/** Sliding-window limiter, in memory. Returns false when the caller must wait. */
export function allow(key: string, limit: number, windowMs: number): boolean {
  const hits: Map<string, number[]> = (g.__notasHits ??= new Map<string, number[]>());
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t: number) => now - t < windowMs);
  if (recent.length >= limit) { hits.set(key, recent); return false; }
  recent.push(now); hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t: number) => now - t < windowMs)) hits.delete(k);
  return true;
}
