// Settings and provider configuration, edited from the app. API keys are encrypted at rest and never sent back.
import { get, run } from "./db";
import { decrypt, encrypt } from "./security";

export const getSetting = (key: string): string | null => get<{ value: string }>("select value from settings where key = ?", key)?.value ?? null;
export const setSetting = (key: string, value: string) =>
  run("insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", key, value);

export type ProviderKind = "stt" | "llm";

/** Provider a user works with: their own choice, else the household default set by the admin, else the demo one. */
export const effectiveProvider = (kind: ProviderKind, userId: string): string =>
  getSetting(`u.${userId}.${kind}.provider`) ?? getSetting(`${kind}.provider`) ?? "mock";
export const setUserProvider = (kind: ProviderKind, userId: string, id: string) => setSetting(`u.${userId}.${kind}.provider`, id);
export type ProviderCfg = { apiKey?: string; baseUrl?: string; model?: string };

export function readProviderCfg(kind: ProviderKind, id: string): ProviderCfg {
  const raw = getSetting(`provider.${kind}.${id}`);
  if (!raw) return {};
  const j = JSON.parse(raw) as { apiKey?: string; baseUrl?: string; model?: string };
  let apiKey: string | undefined;
  try { apiKey = j.apiKey ? decrypt(j.apiKey) : undefined; } catch { apiKey = undefined; } // master key changed: key must be re-entered
  return { apiKey, baseUrl: j.baseUrl, model: j.model };
}

/** apiKey: undefined = keep, null or "" = remove, string = replace. */
export function writeProviderCfg(kind: ProviderKind, id: string, patch: { apiKey?: string | null; baseUrl?: string; model?: string }) {
  const raw = getSetting(`provider.${kind}.${id}`);
  const cur = raw ? (JSON.parse(raw) as { apiKey?: string; baseUrl?: string; model?: string }) : {};
  if (patch.apiKey !== undefined) cur.apiKey = patch.apiKey ? encrypt(patch.apiKey) : undefined;
  if (patch.baseUrl !== undefined) cur.baseUrl = patch.baseUrl.trim() || undefined;
  if (patch.model !== undefined) cur.model = patch.model.trim() || undefined;
  setSetting(`provider.${kind}.${id}`, JSON.stringify(cur));
}
