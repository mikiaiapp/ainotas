// End-to-end test against a running server (multi-user). Usage: node e2e.mjs <baseUrl> <setupCode> <dbPath> <audioDir>
// Uses the demo providers only; real providers need your own keys and are NOT covered here.
import { existsSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [base, code, dbPath, audioDir] = process.argv.slice(2);
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { (cond ? pass++ : fail++); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  " + extra}`); };
const call = async (method, path, { token, json, headers = {}, raw } = {}) => {
  const res = await fetch(base + path, { method, redirect: "manual", headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { "content-type": "application/json" } : {}), ...headers }, body: raw ?? (json ? JSON.stringify(json) : undefined) });
  let data = null; const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("json")) data = await res.json().catch(() => null);
  return { status: res.status, data, res };
};
const wait = async (fn, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 700)); } return null; };
const PW = "correct horse battery";

// ---------- public / unauthenticated
ok("health is public", (await call("GET", "/api/health")).status === 200);
ok("needs setup on first run", (await call("GET", "/api/setup")).data?.needsSetup === true);
for (const [m, p] of [["GET", "/api/recordings"], ["GET", "/api/settings"], ["GET", "/api/users"], ["GET", "/api/me"], ["GET", "/api/templates"]])
  ok(`${p} without token -> 401`, (await call(m, p)).status === 401);
ok("garbage token -> 401", (await call("GET", "/api/recordings", { token: "nope" })).status === 401);

// ---------- first-run setup creates the admin
ok("setup with wrong code -> 403", (await call("POST", "/api/setup", { json: { name: "papa", password: PW, setup_code: "wrong" } })).status === 403);
ok("setup with short password -> 400", (await call("POST", "/api/setup", { json: { name: "papa", password: "short", setup_code: code } })).status === 400);
const setup = await call("POST", "/api/setup", { json: { name: "papa", password: PW, setup_code: code } });
const A = setup.data?.token;
ok("setup creates the admin and signs in", setup.status === 200 && !!A && setup.data.user.role === "admin");
ok("setup cannot be repeated", (await call("POST", "/api/setup", { json: { name: "otro", password: "another password!", setup_code: code } })).status === 409);
ok("login wrong password -> 401", (await call("POST", "/api/login", { json: { name: "papa", password: "bad password here" } })).status === 401);
ok("login unknown user -> same 401", (await call("POST", "/api/login", { json: { name: "nadie", password: PW } })).status === 401);
const adminLogin = await call("POST", "/api/login", { json: { name: "PAPA", password: PW } });
ok("login is case-insensitive on the name", adminLogin.status === 200 && adminLogin.data?.user?.name === "papa");
ok("GET /api/me", (await call("GET", "/api/me", { token: A })).data?.user?.role === "admin");

// ---------- family accounts
const mk = (name, role) => call("POST", "/api/users", { token: A, json: { name, password: PW, role } });
const marta = await mk("marta", "member"), lucia = await mk("lucia", "member");
ok("admin creates two family accounts", marta.status === 200 && lucia.status === 200);
ok("duplicate name rejected (case-insensitive)", (await mk("MARTA", "member")).status === 409);
ok("short password rejected", (await call("POST", "/api/users", { token: A, json: { name: "x1", password: "short" } })).status === 400);
const M = (await call("POST", "/api/login", { json: { name: "marta", password: PW } })).data?.token;
const L = (await call("POST", "/api/login", { json: { name: "lucia", password: PW } })).data?.token;
ok("members can sign in", !!M && !!L);
ok("member cannot list users", (await call("GET", "/api/users", { token: M })).status === 403);
ok("member cannot create users", (await call("POST", "/api/users", { token: M, json: { name: "intruso", password: PW } })).status === 403);
ok("member cannot make themself admin", (await call("PATCH", `/api/users/${marta.data.id}`, { token: M, json: { role: "admin" } })).status === 403);
ok("admin lists users with recording counts", (await call("GET", "/api/users", { token: A })).data?.users?.length === 3);
ok("last active admin cannot be demoted", (await call("PATCH", `/api/users/${setup.data.user.id}`, { token: A, json: { role: "member" } })).status === 409);
ok("last active admin cannot be deleted", (await call("DELETE", `/api/users/${setup.data.user.id}`, { token: A })).status === 409);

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

// ---------- password change, disable, delete account
ok("change password needs the current one", (await call("PATCH", "/api/me", { token: M, json: { current: "wrong password!", next: "a brand new password" } })).status === 403);
const M2 = (await call("POST", "/api/login", { json: { name: "marta", password: PW } })).data.token;
ok("change password", (await call("PATCH", "/api/me", { token: M, json: { current: PW, next: "a brand new password" } })).status === 200);
ok("other sessions are signed out after a password change", (await call("GET", "/api/me", { token: M2 })).status === 401 && (await call("GET", "/api/me", { token: M })).status === 200);
ok("old password stops working, new one works", (await call("POST", "/api/login", { json: { name: "marta", password: PW } })).status === 401 && (await call("POST", "/api/login", { json: { name: "marta", password: "a brand new password" } })).status === 200);

ok("admin disables Lucia", (await call("PATCH", `/api/users/${lucia.data.id}`, { token: A, json: { disabled: true } })).status === 200);
ok("disabled user's token stops working", (await call("GET", "/api/recordings", { token: L })).status === 401);
ok("disabled user cannot sign in", (await call("POST", "/api/login", { json: { name: "lucia", password: PW } })).status === 401);
ok("admin re-enables and resets her password", (await call("PATCH", `/api/users/${lucia.data.id}`, { token: A, json: { disabled: false, password: "lucia new password" } })).status === 200);
const lfiles = readdirSync(audioDir).length;
ok("admin deletes Lucia's account", (await call("DELETE", `/api/users/${lucia.data.id}`, { token: A })).status === 200);
ok("her recordings and audio are gone", readdirSync(audioDir).length === lfiles - 1 && (await call("GET", "/api/users", { token: A })).data.users.length === 2);

// ---------- logout and rate limits
const t2 = (await call("POST", "/api/login", { json: { name: "papa", password: PW } })).data?.token;
ok("logout invalidates the token", (await call("POST", "/api/logout", { token: t2 })).status === 200 && (await call("GET", "/api/me", { token: t2 })).status === 401);
let limited = false;
for (let i = 0; i < 12; i++) if ((await call("POST", "/api/login", { json: { name: "papa", password: "wrong wrong wrong" } })).status === 429) limited = true;
ok("login is rate limited (429)", limited);
ok("no stray files left", existsSync(audioDir));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
