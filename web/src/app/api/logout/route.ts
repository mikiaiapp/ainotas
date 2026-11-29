import { route } from "@/lib/core";
import { run } from "@/lib/db";
import { sha256 } from "@/lib/security";

// POST /api/logout: this device. Body { all: true } signs this user out everywhere.
export const POST = route(async (req, _p, user) => {
  let all = false;
  try { all = !!((await req.json()) as { all?: boolean }).all; } catch { /* no body */ }
  if (all) run("delete from sessions where user_id = ?", user.id);
  else run("delete from sessions where token_hash = ?", sha256((req.headers.get("authorization") ?? "").slice(7)));
  return { ok: true };
});
