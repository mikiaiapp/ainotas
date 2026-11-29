import { route } from "@/lib/core";
import { all } from "@/lib/db";

// Your own keys. The public key is never returned.
export const GET = route(async (_req, _p, user) => ({
  passkeys: all("select id, name, created_at as createdAt, last_used as lastUsed from passkeys where user_id = ? order by created_at", user.id),
}));
