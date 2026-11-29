import { z } from "zod";
import { body, route } from "@/lib/core";
import { all, newId, nowIso, run } from "@/lib/db";

// Built-in templates plus YOUR own (other people's custom templates are not listed).
export const GET = route(async (_req, _p, user) => ({
  templates: all("select id, name, category, is_builtin from templates where is_builtin = 1 or user_id = ? order by is_builtin desc, name", user.id),
}));

export const POST = route(async (req, _p, user) => {
  const i = await body(req, z.object({ name: z.string().min(1).max(60), prompt: z.string().min(10).max(2000), category: z.string().max(30).default("personal") }));
  const id = newId();
  run("insert into templates (id, user_id, name, category, prompt, is_builtin, created_at) values (?, ?, ?, ?, ?, 0, ?)", id, user.id, i.name, i.category, i.prompt, nowIso());
  return { id };
});
