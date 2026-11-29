import { z } from "zod";
import { body, HttpError, limit, publicRoute } from "@/lib/core";
import { get, newId, nowIso, run, tx } from "@/lib/db";
import { hashPassword, randomToken, safeEqual, sha256 } from "@/lib/security";
import { getSetting } from "@/lib/settings";

const hasUsers = () => (get<{ c: number }>("select count(*) as c from users")?.c ?? 0) > 0;

// GET /api/setup: does this server still need its first (admin) account?
export const GET = publicRoute(async () => ({ needsSetup: !hasUsers() }));

// POST /api/setup: claim a fresh server by creating the admin account. Needs the setup code from the log / data folder.
// Other family members are then created by the admin (POST /api/users); there is no open sign-up.
export const POST = publicRoute(async (req) => {
  limit(req, "setup", 5, 60_000);
  if (hasUsers()) throw new HttpError(409, "Already configured");
  const { name, password, setup_code } = await body(req, z.object({
    name: z.string().trim().min(2).max(40), password: z.string().min(10).max(200), setup_code: z.string().min(1).max(100) }));
  const code = getSetting("setup_code");
  if (!code || !safeEqual(code, setup_code)) throw new HttpError(403, "Invalid setup code");
  const userId = newId(), token = randomToken();
  tx(() => {
    run("insert into users (id, name, password_hash, role, created_at) values (?, ?, ?, 'admin', ?)", userId, name, hashPassword(password), nowIso());
    run("delete from settings where key = 'setup_code'");
    run("insert into sessions (token_hash, user_id, created_at, last_used_at) values (?, ?, ?, ?)", sha256(token), userId, nowIso(), nowIso());
  });
  return { token, user: { id: userId, name, role: "admin" } };
});
