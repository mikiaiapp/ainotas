import { publicRoute } from "@/lib/core";
import { get } from "@/lib/db";

export const GET = publicRoute(async () => { get("select 1"); return { ok: true }; });
