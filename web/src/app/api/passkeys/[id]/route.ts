import { HttpError, route } from "@/lib/core";
import { run } from "@/lib/db";

export const DELETE = route<{ id: string }>(async (_req, { id }, user) => {
  if (run("delete from passkeys where id = ? and user_id = ?", id, user.id).changes === 0) throw new HttpError(404, "Not found");
  return { ok: true };
});
