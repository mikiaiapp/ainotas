// Runs the shared passkey test of the user standard (prueba_passkeys.mjs) against this server, which has a MANDATORY second factor.
// The standard test signs in with "e-mail + password" and expects a token, so this wrapper answers that one call by doing the real two
// steps (password, then the authenticator code) and hands every other request through untouched.
// Usage: DB_PATH=<app.db> PRUEBA=<path of prueba_passkeys.mjs> BASE_URL=http://localhost:3200 node test/passkeys.mjs
// The server must be running with APP_URL=BASE_URL. The test account is created here (verified, no mail) and removed afterwards.
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const { DB_PATH, PRUEBA, BASE_URL = "http://localhost:3200" } = process.env;
const EMAIL = "pk-test@example.com", PASS = "Clave-Prueba-1234";
const db = new DatabaseSync(DB_PATH);
const salt = randomBytes(16);
db.prepare("delete from users where email = ?").run(EMAIL);
db.prepare("insert into users (id, email, password_hash, verified, created_at) values (?, ?, ?, 1, ?)")
  .run(crypto.randomUUID(), EMAIL, `scrypt$${salt.toString("hex")}$${scryptSync(PASS, salt, 64).toString("hex")}`, new Date().toISOString());

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const unb32 = (s) => { let bits = ""; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0"); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
const totp = (secret) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac("sha1", unb32(secret)).update(m).digest(); const o = h[h.length - 1] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, "0"); };
const realFetch = globalThis.fetch;
const json = (path, body) => realFetch(BASE_URL + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ s: r.status, j: await r.json() }));
let secret = null;

globalThis.fetch = async (url, init) => {
  if (String(url) !== BASE_URL + "/api/auth/login" || init?.method !== "POST") return realFetch(url, init);
  db.exec("update users set totp_step = 0, failed_count = 0, locked_until = null");
  const { email, password } = JSON.parse(init.body);
  const s1 = await json("/api/auth/login", { email, password });
  let s2;
  if (s1.j.requires2faSetup) { secret = (await json("/api/auth/2fa/setup", { ticket: s1.j.ticket })).j.secret; s2 = await json("/api/auth/2fa/enable", { ticket: s1.j.ticket, code: totp(secret) }); }
  else if (s1.j.requires2fa) s2 = await json("/api/auth/login/2fa", { ticket: s1.j.ticket, code: totp(secret) });
  else s2 = s1;
  return new Response(JSON.stringify(s2.j), { status: s2.s, headers: { "content-type": "application/json" } });
};
process.env.BASE_URL = BASE_URL; process.env.TEST_USER = EMAIL; process.env.TEST_PASS = PASS;
process.env.LOGIN_PATH = "/api/auth/login"; process.env.LOGIN_USER_FIELD = "email"; process.env.LOGIN_PASS_FIELD = "password";
process.on("exit", () => { db.prepare("delete from users where email = ?").run(EMAIL); });
await import(PRUEBA);
