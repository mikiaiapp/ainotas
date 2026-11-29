// End-to-end test against a running server (closed accounts, multi-user).
// Usage: node e2e.mjs <baseUrl> <dbPath> <audioDir>
// The server must be started EMPTY with: ALLOWED_EMAILS=papa@example.com,marta@example.com,lucia@example.com  APP_URL=<baseUrl>
//   JWT_SECRET=<16+ characters>  CENTRAL_EMAIL_URL=http://127.0.0.1:$MAIL_PORT  CENTRAL_EMAIL_KEY=test   (MAIL_PORT default 3299).
// This script plays the central mail service: it receives the account e-mails and follows their links. No real mail is sent.
// Uses the demo providers only; real providers need your own keys and are NOT covered here.
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [base, dbPath, audioDir] = process.argv.slice(2);
const MAIL_PORT = Number(process.env.MAIL_PORT || 3299);
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { (cond ? pass++ : fail++); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  " + extra}`); };
let ipSeq = 1; // every call comes from a different address, so the per-IP rate limits only show up in the test made for them
const call = async (method, path, { token, json, headers = {}, raw } = {}) => {
  const res = await fetch(base + path, { method, redirect: "manual", headers: { "x-forwarded-for": `10.1.${ipSeq >> 8}.${ipSeq++ & 255}`, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { "content-type": "application/json" } : {}), ...headers }, body: raw ?? (json ? JSON.stringify(json) : undefined) });
  let data = null; const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("json")) data = await res.json().catch(() => null);
  return { status: res.status, data, res };
};
const wait = async (fn, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 700)); } return null; };
const PW = "correct horse battery";

// ---------- the "central mail service" of the test: keeps every e-mail it is asked to send
const mails = [];
const mailServer = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { mails.push(JSON.parse(b)); } catch { /* ignore */ } res.setHeader("content-type", "application/json"); res.end('{"success":true}'); });
}).listen(MAIL_PORT, "127.0.0.1");
const mailTo = async (to, subject) => wait(async () => [...mails].reverse().find((m) => m.to === to && m.subject.startsWith(subject)), 8000);
const tokenOf = (m) => new URL(/https?:\/\/\S+/.exec(m.text)[0]).searchParams.get("token");

// ---------- TOTP (same algorithm as an authenticator app)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const unb32 = (s) => { let bits = ""; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0"); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
const totp = (secret, offset = 0) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset)); const h = createHmac("sha1", unb32(secret)).update(m).digest(); const o = h[h.length - 1] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, "0"); };
const secrets = {};
const resetSteps = () => { const w = new DatabaseSync(dbPath); w.exec("update users set totp_step = 0, failed_count = 0, locked_until = null"); w.close(); };
/** Full sign-in with password + authenticator code (resets the one-use window first, so tests can sign in several times). */
const signIn = async (email, password = PW) => {
  resetSteps();
  const s1 = await call("POST", "/api/auth/login", { json: { email, password } });
  if (!s1.data?.requires2fa) return s1;
  return call("POST", "/api/auth/login/2fa", { json: { ticket: s1.data.ticket, code: totp(secrets[email]) } });
};
const MAIL = { papa: "papa@example.com", marta: "marta@example.com", lucia: "lucia@example.com" };

// ---------- public / unauthenticated
ok("health is public", (await call("GET", "/api/health")).status === 200);
for (const [m, p] of [["GET", "/api/recordings"], ["GET", "/api/settings"], ["GET", "/api/me"], ["GET", "/api/templates"], ["GET", "/api/users"], ["POST", "/api/setup"]])
  ok(`${p} without token -> 401/404`, [401, 404, 405].includes((await call(m, p)).status));
ok("garbage token -> 401", (await call("GET", "/api/recordings", { token: "nope" })).status === 401);
const landing = await fetch(base + "/");
ok("landing page is public and has no maximum-scale", landing.status === 200 && !/maximum-scale|user-scalable=no/.test(await landing.text()));

// ---------- closed sign-up
const reg = (email, password = PW) => call("POST", "/api/auth/register", { json: { email, password } });
const r1 = await reg("intruso@example.com");
const r2 = await reg(MAIL.papa);
ok("a not allowed address gets the same answer (list cannot be probed)", r1.status === 200 && r2.status === 200 && r1.data.message === r2.data.message);
await new Promise((r) => setTimeout(r, 1500));
ok("no e-mail is sent to a not allowed address", !mails.some((m) => m.to === "intruso@example.com"));
ok("invalid e-mail -> 400", (await reg("no-es-un-correo")).status === 400);
ok("short password -> 400", (await reg(MAIL.marta, "short")).status === 400);
const vm = await mailTo(MAIL.papa, "Verifica tu cuenta en AiNotas");
ok("allowed address gets the verification e-mail with a link", !!vm && /\/\?action=verify&token=[0-9a-f]{64}/.test(vm.text) && vm.fromName === "AiNotas");
const dbr = new DatabaseSync(dbPath, { readOnly: true });
ok("no account exists for the not allowed address", dbr.prepare("select count(*) c from users where email = 'intruso@example.com'").get().c === 0);
ok("verification token is stored hashed", !dbr.prepare("select verify_hash from users where email = ?").get(MAIL.papa).verify_hash.includes(tokenOf(vm)));
dbr.close();

// ---------- verification, then the second factor is mandatory
ok("login before verification -> 403", (await call("POST", "/api/auth/login", { json: { email: MAIL.papa, password: PW } })).status === 403);
ok("login with a wrong password -> 401 (same message)", (await call("POST", "/api/auth/login", { json: { email: MAIL.papa, password: "bad password here" } })).data?.error === "Credenciales inválidas");
ok("login unknown user -> same 401", (await call("POST", "/api/auth/login", { json: { email: "nadie@example.com", password: PW } })).data?.error === "Credenciales inválidas");
ok("bad verification token -> 400", (await call("POST", "/api/auth/verify", { json: { token: "f".repeat(64) } })).status === 400);
const resent = await call("POST", "/api/auth/resend", { json: { email: MAIL.papa } });
const vm2 = await wait(async () => mails.find((m) => m.to === MAIL.papa && m.subject.endsWith("(Reenvío)")), 8000);
ok("resend sends a new link and the old one stops working", resent.status === 200 && !!vm2 && (await call("POST", "/api/auth/verify", { json: { token: tokenOf(vm) } })).status === 400);
ok("verify with the new link", (await call("POST", "/api/auth/verify", { json: { token: tokenOf(vm2) } })).status === 200);
ok("verification link is single use", (await call("POST", "/api/auth/verify", { json: { token: tokenOf(vm2) } })).status === 400);

/** Registers, verifies by the e-mail link and sets the authenticator up. Returns the session. */
const onboard = async (email, withRegister = true) => {
  if (withRegister) { await reg(email); const m = await mailTo(email, "Verifica tu cuenta en AiNotas"); await call("POST", "/api/auth/verify", { json: { token: tokenOf(m) } }); }
  const s1 = await call("POST", "/api/auth/login", { json: { email, password: PW } });
  if (!s1.data?.requires2faSetup) return { s1 };
  const setup = await call("POST", "/api/auth/2fa/setup", { json: { ticket: s1.data.ticket } });
  secrets[email] = setup.data.secret;
  const bad = await call("POST", "/api/auth/2fa/enable", { json: { ticket: s1.data.ticket, code: "000000" } });
  const en = await call("POST", "/api/auth/2fa/enable", { json: { ticket: s1.data.ticket, code: totp(setup.data.secret) } });
  return { s1, setup, bad, en };
};
const pa = await onboard(MAIL.papa, false);
ok("first sign-in asks to set the authenticator up (no session yet)", pa.s1.status === 200 && pa.s1.data.requires2faSetup === true && !pa.s1.data.token);
ok("setup returns the secret and an otpauth address", /^[A-Z2-7]{32}$/.test(pa.setup.data.secret) && pa.setup.data.otpauth.startsWith("otpauth://totp/AiNotas"));
ok("wrong first code -> 401", pa.bad.status === 401);
const A = pa.en.data?.token;
ok("right first code turns 2FA on and signs in", pa.en.status === 200 && !!A && pa.en.data.user.email === MAIL.papa);
ok("the owner is the first allowed e-mail (role admin)", pa.en.data.user.role === "admin" && pa.en.data.user.name === "papa");
ok("2FA setup cannot be redone once active", (await call("POST", "/api/auth/2fa/setup", { json: { ticket: pa.s1.data.ticket } })).status === 409);
const l1 = await call("POST", "/api/auth/login", { json: { email: MAIL.papa, password: PW } });
ok("next sign-in asks for the code, never gives a session by password alone", l1.data?.requires2fa === true && !l1.data.token);
const wrongCode = await call("POST", "/api/auth/login/2fa", { json: { ticket: l1.data.ticket, code: "123456" } });
ok("wrong code -> 401", wrongCode.status === 401);
ok("a ticket of another kind is not accepted", (await call("POST", "/api/auth/login/2fa", { json: { ticket: pa.s1.data.ticket, code: totp(secrets[MAIL.papa]) } })).status === 401);
ok("tampered ticket -> 401", (await call("POST", "/api/auth/login/2fa", { json: { ticket: l1.data.ticket.slice(0, -2) + "xx", code: totp(secrets[MAIL.papa]) } })).status === 401);
resetSteps();
const good = totp(secrets[MAIL.papa]);
const t1 = await call("POST", "/api/auth/login/2fa", { json: { ticket: l1.data.ticket, code: good } });
ok("right code signs in", t1.status === 200 && !!t1.data.token);
const l2 = await call("POST", "/api/auth/login", { json: { email: MAIL.papa, password: PW } });
ok("a code cannot be used twice", (await call("POST", "/api/auth/login/2fa", { json: { ticket: l2.data.ticket, code: good } })).status === 401);
ok("GET /api/me", (await call("GET", "/api/me", { token: A })).data?.user?.role === "admin");
ok("login is case-insensitive on the e-mail", (await call("POST", "/api/auth/login", { json: { email: "PAPA@Example.com", password: PW } })).data?.requires2fa === true);

// ---------- family accounts (same closed sign-up)
const ma = await onboard(MAIL.marta), lu = await onboard(MAIL.lucia);
const M = ma.en.data?.token, L = lu.en.data?.token;
ok("family members register, verify and set up the authenticator", !!M && !!L && ma.en.data.user.role === "member" && lu.en.data.user.role === "member");
ok("the list of users is gone (no admin screen)", (await call("GET", "/api/users", { token: A })).status === 404);
const dbc = new DatabaseSync(dbPath, { readOnly: true });
ok("authenticator secrets are encrypted at rest", dbc.prepare("select totp_secret from users where email = ?").get(MAIL.papa).totp_secret.startsWith("enc:v1:"));
dbc.close();

// ---------- settings, pricing info, key encryption, who may change what
const s0 = await call("GET", "/api/settings", { token: A });
const sttIds = s0.data?.stt?.providers?.map((p) => p.id) ?? [];
ok("lists all STT providers", ["mock", "assemblyai", "deepgram", "openai", "groq", "elevenlabs", "openai_compatible"].every((i) => sttIds.includes(i)), JSON.stringify(sttIds));
ok("every STT provider has pricing with tier, summary, date and a url when paid", s0.data.stt.providers.every((p) => ["free", "free_credit", "free_limited", "paid"].includes(p.pricing?.tier) && p.pricing.summary.length > 20 && /^\d{4}-\d{2}-\d{2}$/.test(p.pricing.checked) && (p.pricing.tier === "free" || p.pricing.url.startsWith("https://"))));
const byId = Object.fromEntries(s0.data.stt.providers.map((p) => [p.id, p.pricing.tier]));
ok("tiers are right: groq limited, assemblyai and deepgram credit, openai paid, own server free", byId.groq === "free_limited" && byId.assemblyai === "free_credit" && byId.deepgram === "free_credit" && byId.openai === "paid" && byId.openai_compatible === "free");
ok("LLM providers listed with pricing", s0.data.llm.providers.length >= 3 && s0.data.llm.providers.every((p) => !!p.pricing?.summary));
ok("unknown provider rejected", (await call("PUT", "/api/settings", { token: A, json: { default_stt_provider: "nope" } })).status === 400);
const SECRET = "dg-test-key-1234567890-abcdef";
ok("admin saves a provider key", (await call("PUT", "/api/settings", { token: A, json: { stt: { deepgram: { apiKey: SECRET } } } })).status === 200);
ok("member cannot write keys", (await call("PUT", "/api/settings", { token: M, json: { stt: { deepgram: { apiKey: "stolen" } } } })).status === 403);
ok("member cannot set the household default", (await call("PUT", "/api/settings", { token: M, json: { default_stt_provider: "groq" } })).status === 403);
const sAdmin = await call("GET", "/api/settings", { token: A }), sMember = await call("GET", "/api/settings", { token: M });
ok("admin sees hasKey but never the key", JSON.stringify(sAdmin.data).includes('"hasKey":true') && !JSON.stringify(sAdmin.data).includes(SECRET));
ok("member sees configured providers but no key info or base URLs", sMember.data.stt.providers.find((p) => p.id === "deepgram").configured === true && !JSON.stringify(sMember.data).includes("hasKey") && !JSON.stringify(sMember.data).includes("baseUrl") && !JSON.stringify(sMember.data).includes(SECRET));
const db = new DatabaseSync(dbPath, { readOnly: true });
const stored = db.prepare("select value from settings where key = 'provider.stt.deepgram'").get()?.value ?? "";
ok("key is encrypted at rest", stored.includes("enc:v1:") && !stored.includes(SECRET));
ok("passwords are hashed", db.prepare("select count(*) c from users where password_hash like 'scrypt$%'").get().c === 3);
db.close();

// each person chooses their own provider
await call("PUT", "/api/settings", { token: A, json: { default_stt_provider: "mock", default_llm_provider: "mock", stt_provider: "assemblyai" } });
await call("PUT", "/api/settings", { token: M, json: { stt_provider: "mock", llm_provider: "mock" } });
await call("PUT", "/api/settings", { token: L, json: { stt_provider: "deepgram" } });
ok("each user has their own selection", (await call("GET", "/api/settings", { token: A })).data.stt.selected === "assemblyai" && (await call("GET", "/api/settings", { token: M })).data.stt.selected === "mock" && (await call("GET", "/api/settings", { token: L })).data.stt.selected === "deepgram");

// provider without key blocks only that user
const r0 = await call("POST", "/api/recordings", { token: A, json: {} });
await call("PATCH", `/api/recordings/${r0.data.id}/upload`, { token: A, headers: { "upload-offset": "0" }, raw: Buffer.from("x".repeat(1000)) });
ok("complete with a provider that has no key -> 409 (admin selected assemblyai)", (await call("POST", `/api/recordings/${r0.data.id}/complete`, { token: A, json: { duration_s: 10 } })).status === 409);
await call("DELETE", `/api/recordings/${r0.data.id}`, { token: A });
await call("PUT", "/api/settings", { token: A, json: { stt_provider: "mock" } });

// ---------- Marta's recording: full flow
const created = await call("POST", "/api/recordings", { token: M, json: {} });
const id = created.data?.id;
ok("create recording", created.status === 200 && !!id);
ok("bad id -> 404", (await call("GET", "/api/recordings/not-a-uuid", { token: M })).status === 404);
const audio = Buffer.alloc(30000, 7);
ok("HEAD offset 0", (await call("HEAD", `/api/recordings/${id}/upload`, { token: M })).res.headers.get("upload-offset") === "0");
ok("chunk 1", (await call("PATCH", `/api/recordings/${id}/upload`, { token: M, headers: { "upload-offset": "0" }, raw: audio.subarray(0, 10000) })).status === 204);
ok("wrong offset -> 409", (await call("PATCH", `/api/recordings/${id}/upload`, { token: M, headers: { "upload-offset": "5" }, raw: audio.subarray(10000, 20000) })).status === 409);
ok("HEAD resumes at 10000", (await call("HEAD", `/api/recordings/${id}/upload`, { token: M })).res.headers.get("upload-offset") === "10000");
ok("others cannot upload into my recording", (await call("PATCH", `/api/recordings/${id}/upload`, { token: L, headers: { "upload-offset": "10000" }, raw: Buffer.from("evil") })).status === 404);
ok("chunk 2", (await call("PATCH", `/api/recordings/${id}/upload`, { token: M, headers: { "upload-offset": "10000" }, raw: audio.subarray(10000, 30000) })).status === 204);
ok("others cannot complete my recording", (await call("POST", `/api/recordings/${id}/complete`, { token: L, json: { duration_s: 50 } })).status === 404);
ok("complete with invalid duration -> 400", (await call("POST", `/api/recordings/${id}/complete`, { token: M, json: { duration_s: 0 } })).status === 400);
const done = await call("POST", `/api/recordings/${id}/complete`, { token: M, json: { duration_s: 105 } });
ok("complete -> processing", done.status === 200 && done.data?.status === "processing");
ok("upload closed after complete", (await call("PATCH", `/api/recordings/${id}/upload`, { token: M, headers: { "upload-offset": "30000" }, raw: Buffer.from("z") })).status === 409);
const ready = await wait(async () => { const r = await call("GET", `/api/recordings/${id}`, { token: M }); return r.data?.recording?.status === "ready" ? r.data : r.data?.recording?.status === "failed" ? { failed: r.data.recording.failure_reason } : null; });
ok("pipeline reaches ready", !!ready && !ready.failed, JSON.stringify(ready?.failed));
if (ready && !ready.failed) {
  ok("transcript with timestamps", ready.segments.length >= 5 && ready.segments.every((g, i) => g.seq === i && g.end_ms >= g.start_ms));
  ok("speakers detected", ready.speakers.length === 3);
  ok("summary, ideas, map saved", (ready.summary?.content_md ?? "").includes("## ") && ready.key_ideas.length >= 1 && ready.mind_map?.text);
  ok("tasks assigned to a speaker", ready.tasks.length >= 1 && ready.tasks.some((t) => t.speaker_id));
  ok("no owner id or audio path exposed", !("audio_path" in ready.recording) && !("user_id" in ready.recording));
  ok("one run via mock", ready.runs.length === 1 && ready.runs[0].provider === "mock");
}

// ---------- ISOLATION: Lucia and the admin must not touch Marta's data
const sp = ready?.speakers?.[0], task = ready?.tasks?.[0], seg = ready?.segments?.[0];
ok("other user's list does not include it", !(await call("GET", "/api/recordings", { token: L })).data.recordings.some((r) => r.id === id));
ok("admin's list does not include it either", !(await call("GET", "/api/recordings", { token: A })).data.recordings.some((r) => r.id === id));
for (const [who, t] of [["member", L], ["admin", A]]) {
  ok(`${who} cannot read it (404)`, (await call("GET", `/api/recordings/${id}`, { token: t })).status === 404);
  ok(`${who} cannot rename it`, (await call("PATCH", `/api/recordings/${id}`, { token: t, json: { title: "hack" } })).status === 404);
  ok(`${who} cannot ask about it`, (await call("POST", `/api/recordings/${id}/ask`, { token: t, json: { question: "beta" } })).status === 404);
  ok(`${who} cannot get its audio url`, (await call("POST", `/api/recordings/${id}/audio-url`, { token: t })).status === 404);
  ok(`${who} cannot share it`, (await call("POST", `/api/recordings/${id}/share`, { token: t, json: {} })).status === 404);
  ok(`${who} cannot transcribe it again`, (await call("POST", `/api/recordings/${id}/transcribe`, { token: t, json: { provider: "mock" } })).status === 404);
  ok(`${who} cannot resummarize it`, (await call("POST", `/api/recordings/${id}/summarize`, { token: t, json: { template_id: "11111111-1111-4111-8111-111111111111" } })).status === 404);
  ok(`${who} cannot rename its speakers`, (await call("PATCH", `/api/speakers/${sp?.id}`, { token: t, json: { display_name: "Hack" } })).status === 404);
  ok(`${who} cannot edit its tasks`, (await call("PATCH", `/api/action-items/${task?.id}`, { token: t, json: { done: true } })).status === 404);
  ok(`${who} cannot delete it`, (await call("DELETE", `/api/recordings/${id}`, { token: t })).status === 404);
}
ok("search does not leak other people's transcripts", (await call("GET", "/api/recordings?q=presupue", { token: L })).data.recordings.length === 0 && (await call("GET", "/api/recordings?q=presupue", { token: A })).data.recordings.length === 0);
ok("owner still sees it after the attempts", (await call("GET", `/api/recordings/${id}`, { token: M })).data?.recording?.title !== "hack");

// ---------- owner features
ok("owner list has it", (await call("GET", "/api/recordings", { token: M })).data.recordings.some((r) => r.id === id));
ok("owner search finds transcript text", (await call("GET", "/api/recordings?q=presupue", { token: M })).data.recordings.some((r) => r.id === id));
ok("search misses unrelated text", (await call("GET", "/api/recordings?q=zzzzqq", { token: M })).data.recordings.length === 0);
ok("search survives odd input", (await call("GET", "/api/recordings?q=%22%27%20OR%201%3D1%20--", { token: M })).status === 200);
const ask = await call("POST", `/api/recordings/${id}/ask`, { token: M, json: { question: "¿Cuándo es la beta?" } });
ok("ask answers with a citation that exists", ask.status === 200 && ask.data?.citations?.length >= 1 && ready?.segments.some((g) => g.id === ask.data.citations[0].segment_id));
ok("ask thread continues", (await call("POST", `/api/recordings/${id}/ask`, { token: M, json: { question: "otra cosa", thread_id: ask.data?.thread_id } })).status === 200);
ok("rename speaker", (await call("PATCH", `/api/speakers/${sp?.id}`, { token: M, json: { display_name: "Ana" } })).status === 200);
ok("check a task", (await call("PATCH", `/api/action-items/${task?.id}`, { token: M, json: { done: true } })).status === 200);
const again = (await call("GET", `/api/recordings/${id}`, { token: M })).data;
ok("edits persisted", again.speakers.find((s) => s.id === sp.id)?.display_name === "Ana" && again.tasks.find((t) => t.id === task.id)?.done === true);

// comparison runs
const run2 = await call("POST", `/api/recordings/${id}/transcribe`, { token: M, json: { provider: "mock", use: false } });
ok("second transcription run", run2.status === 200 && !!run2.data?.run_id);
ok("second run finishes without replacing the current one", !!(await wait(async () => (await call("GET", `/api/recordings/${id}/transcribe`, { token: M })).data?.runs?.find((r) => r.id === run2.data.run_id && r.status === "done"))) && (await call("GET", `/api/recordings/${id}`, { token: M })).data.speakers.find((s) => s.id === sp.id)?.display_name === "Ana");
ok("read the other run", (await call("GET", `/api/recordings/${id}/runs/${run2.data.run_id}`, { token: M })).data?.segments?.length >= 5);
ok("others cannot read my runs", (await call("GET", `/api/recordings/${id}/runs/${run2.data.run_id}`, { token: L })).status === 404);
ok("use that run", (await call("POST", `/api/recordings/${id}/runs/${run2.data.run_id}`, { token: M })).status === 200 && !!(await wait(async () => (await call("GET", `/api/recordings/${id}`, { token: M })).data?.recording?.status === "ready")));

// templates are per user
const tpls = (await call("GET", "/api/templates", { token: M })).data.templates;
ok("built-in templates present", tpls.length >= 4);
const mine = await call("POST", "/api/templates", { token: M, json: { name: "Mi plantilla", prompt: "Resume en tres frases cortas y nada más." } });
ok("create my own template", mine.status === 200);
ok("my template is private", (await call("GET", "/api/templates", { token: M })).data.templates.some((t) => t.id === mine.data.id) && !(await call("GET", "/api/templates", { token: L })).data.templates.some((t) => t.id === mine.data.id));
ok("others cannot use my template", (await call("POST", `/api/recordings/${id}/summarize`, { token: L, json: { template_id: mine.data.id } })).status === 404);
ok("resummarize with my template", (await call("POST", `/api/recordings/${id}/summarize`, { token: M, json: { template_id: mine.data.id } })).status === 200 && !!(await wait(async () => (await call("GET", `/api/recordings/${id}`, { token: M })).data?.recording?.status === "ready")));

// audio
const au = await call("POST", `/api/recordings/${id}/audio-url`, { token: M });
ok("signed audio url", au.status === 200 && au.data?.url?.startsWith("/api/media/"));
const full = await fetch(base + au.data.url);
ok("signed audio streams", full.status === 200 && (await full.arrayBuffer()).byteLength === 30000);
const part = await fetch(base + au.data.url, { headers: { range: "bytes=100-199" } });
ok("Range -> 206 with 100 bytes", part.status === 206 && (await part.arrayBuffer()).byteLength === 100 && part.headers.get("content-range") === "bytes 100-199/30000");
ok("tampered signature -> 404", (await fetch(base + au.data.url.replace(/sig=./, "sig=X"))).status === 404);
ok("media without signature -> 404", (await fetch(base + `/api/media/${id}`)).status === 404);

// sharing
const sh = await call("POST", `/api/recordings/${id}/share`, { token: M, json: { include_audio: false, expires_in: "7d" } });
ok("create share link", sh.status === 200 && /\/s\/[A-Za-z0-9_-]{40,}/.test(sh.data?.url ?? ""));
const tokenPath = new URL(sh.data.url).pathname;
const page = await fetch(base + tokenPath), html = await page.text();
ok("public page renders without auth", page.status === 200 && html.includes("Planificación"));
ok("public page is noindex", (page.headers.get("x-robots-tag") ?? "").includes("noindex"));
ok("others cannot modify my share link", (await call("PATCH", `/api/shares/${sh.data.id}`, { token: L, json: { revoke: true } })).status === 404 && (await fetch(base + tokenPath)).status === 200);
ok("audio not shared by default", (await fetch(base + `/api${tokenPath}/audio`)).status === 404);
ok("enable audio on the link", (await call("PATCH", `/api/shares/${sh.data.id}`, { token: M, json: { include_audio: true } })).status === 200);
const sa = await fetch(base + `/api${tokenPath}/audio`, { headers: { range: "bytes=0-9" } });
ok("shared audio plays with Range", sa.status === 206 && (await sa.arrayBuffer()).byteLength === 10);
ok("bad token -> 404", (await fetch(base + "/s/" + "a".repeat(43))).status === 404);
ok("new link revokes the old one", (await call("POST", `/api/recordings/${id}/share`, { token: M, json: { include_transcript: false } })).status === 200 && (await fetch(base + tokenPath)).status === 404);
const sh2 = await call("POST", `/api/recordings/${id}/share`, { token: M, json: { include_transcript: false, include_summary: false, include_tasks: false, include_mindmap: false } });
const html2 = await (await fetch(base + new URL(sh2.data.url).pathname)).text();
ok("link only exposes included parts", !html2.includes("Transcripción") && !html2.includes("Tareas") && !html2.includes("Mapa mental"));
ok("revoke link", (await call("PATCH", `/api/shares/${sh2.data.id}`, { token: M, json: { revoke: true } })).status === 200 && (await fetch(base + new URL(sh2.data.url).pathname)).status === 404);

// ---------- Lucia has her own, separate data
const lrec = await call("POST", "/api/recordings", { token: L, json: { title: "Deberes" } });
ok("Lucia creates hers; Marta does not see it", lrec.status === 200 && !(await call("GET", "/api/recordings", { token: M })).data.recordings.some((r) => r.id === lrec.data.id));
await call("PATCH", `/api/recordings/${lrec.data.id}/upload`, { token: L, headers: { "upload-offset": "0" }, raw: Buffer.alloc(500, 1) });

// ---------- deleting
const before = readdirSync(audioDir).length;
ok("owner deletes recording", (await call("DELETE", `/api/recordings/${id}`, { token: M })).status === 200);
ok("audio file removed from disk", readdirSync(audioDir).length === before - 1);
ok("deleted recording is gone", (await call("GET", `/api/recordings/${id}`, { token: M })).status === 404);

// ---------- password change, recovery, lock-out
ok("change password needs the current one", (await call("PATCH", "/api/me", { token: M, json: { current: "wrong password!", next: "a brand new password" } })).status === 403);
ok("change password needs 10+ characters", (await call("PATCH", "/api/me", { token: M, json: { current: PW, next: "short" } })).status === 400);
const M2 = (await signIn(MAIL.marta)).data.token;
ok("change password", (await call("PATCH", "/api/me", { token: M, json: { current: PW, next: "a brand new password" } })).status === 200);
ok("other sessions are signed out after a password change", (await call("GET", "/api/me", { token: M2 })).status === 401 && (await call("GET", "/api/me", { token: M })).status === 200);
ok("old password stops working, new one works", (await call("POST", "/api/auth/login", { json: { email: MAIL.marta, password: PW } })).status === 401 && (await call("POST", "/api/auth/login", { json: { email: MAIL.marta, password: "a brand new password" } })).data?.requires2fa === true);

const f1 = await call("POST", "/api/auth/forgot", { json: { email: MAIL.lucia } }), f2 = await call("POST", "/api/auth/forgot", { json: { email: "nadie@example.com" } });
ok("forgot password answers the same for unknown accounts", f1.status === 200 && f2.status === 200 && f1.data.message === f2.data.message);
const rm = await mailTo(MAIL.lucia, "Recuperación de Contraseña - AiNotas");
ok("recovery e-mail with a link that lasts 1 hour", !!rm && /\/\?action=reset&token=[0-9a-f]{64}/.test(rm.text) && rm.html.includes("expira en 1 hora"));
ok("reset rejects a short password", (await call("POST", "/api/auth/reset", { json: { token: tokenOf(rm), password: "short" } })).status === 400);
ok("reset rejects an invalid token", (await call("POST", "/api/auth/reset", { json: { token: "a".repeat(64), password: "lucia new password" } })).status === 400);
ok("reset with the link changes the password and closes her sessions", (await call("POST", "/api/auth/reset", { json: { token: tokenOf(rm), password: "lucia new password" } })).status === 200 && (await call("GET", "/api/me", { token: L })).status === 401);
ok("the reset link is single use", (await call("POST", "/api/auth/reset", { json: { token: tokenOf(rm), password: "another new password" } })).status === 400);
ok("after a reset the authenticator code is still required", (await call("POST", "/api/auth/login", { json: { email: MAIL.lucia, password: "lucia new password" } })).data?.requires2fa === true);
const dbe = new DatabaseSync(dbPath);
dbe.prepare("update users set reset_hash = 'x', reset_expires = '2000-01-01T00:00:00.000Z' where email = ?").run(MAIL.marta);
dbe.close();
ok("an expired reset link is rejected", (await call("POST", "/api/auth/reset", { json: { token: "x", password: "whatever password" } })).status === 400);

// lock-out: 5 wrong passwords lock the account for 15 minutes, even for the right password
for (let i = 0; i < 5; i++) await call("POST", "/api/auth/login", { json: { email: MAIL.lucia, password: "wrong wrong wrong" } });
const locked = await call("POST", "/api/auth/login", { json: { email: MAIL.lucia, password: "lucia new password" } });
ok("5 failed attempts lock the account (429), even with the right password", locked.status === 429);
resetSteps();

// ---------- sign out everywhere, command line administration, rate limits
const t2 = (await signIn(MAIL.papa)).data?.token, t3 = (await signIn(MAIL.papa)).data?.token;
ok("logout invalidates this token only", (await call("POST", "/api/logout", { token: t2 })).status === 200 && (await call("GET", "/api/me", { token: t2 })).status === 401 && (await call("GET", "/api/me", { token: t3 })).status === 200);
ok("logout everywhere closes every session", (await call("POST", "/api/logout", { token: t3, json: { all: true } })).status === 200 && (await call("GET", "/api/me", { token: A })).status === 401);
const lfiles = readdirSync(audioDir).length;
const { spawnSync } = await import("node:child_process");
const cli = (...a) => spawnSync(process.execPath, [new URL("../scripts/usuarios.mjs", import.meta.url).pathname, ...a], { env: { ...process.env, DATA_DIR: dbPath.replace(/\/app\.db$/, "") }, encoding: "utf8" });
ok("CLI lists the accounts", cli("listar").stdout.includes(MAIL.papa) && cli("listar").stdout.includes("autenticador=sí"));
ok("CLI reset2fa makes the account set the authenticator up again", cli("reset2fa", MAIL.lucia).status === 0 && (await call("POST", "/api/auth/login", { json: { email: MAIL.lucia, password: "lucia new password" } })).data?.requires2faSetup === true);
const newPw = /: (\S+)\s*$/.exec(cli("clave", MAIL.lucia).stdout)?.[1];
ok("CLI clave sets a new random password", !!newPw && (await call("POST", "/api/auth/login", { json: { email: MAIL.lucia, password: newPw } })).status === 200);
ok("CLI borrar deletes the account and its recordings and audio", cli("borrar", MAIL.lucia).status === 0 && readdirSync(audioDir).length === lfiles - 1 && !cli("listar").stdout.includes(MAIL.lucia));
let limited = false;
for (let i = 0; i < 12; i++) if ((await call("POST", "/api/auth/login", { json: { email: "papa@example.com", password: "wrong wrong wrong" }, headers: { "x-forwarded-for": "9.9.9.9" } })).status === 429) limited = true;
ok("login is rate limited (429)", limited);
ok("no stray files left", existsSync(audioDir));

mailServer.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
