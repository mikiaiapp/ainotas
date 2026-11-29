// Provider settings. Everyone sees which providers are configured, with their price/free-tier info, and picks their own.
// Only an admin can enter keys, base URLs and models, or set the household default. Keys are never returned.
import { z } from "zod";
import { body, HttpError, requireAdmin, route, type User } from "@/lib/core";
import { isLlmProvider, llmList } from "@/lib/llm";
import { llmPricing, sttPricing, type Pricing } from "@/lib/pricing";
import { effectiveProvider, getSetting, readProviderCfg, setSetting, setUserProvider, writeProviderCfg, type ProviderKind } from "@/lib/settings";
import { isSttProvider, sttList } from "@/lib/stt";

type Info = { id: string; name: string; notes: string; needsKey: boolean; needsBaseUrl: boolean; defaultModel: string; defaultBaseUrl?: string; diarization?: boolean };

function describe(kind: ProviderKind, list: Info[], prices: Record<string, Pricing>, admin: boolean) {
  return list.map((p) => {
    const cfg = readProviderCfg(kind, p.id);
    // A provider that needs an address only counts as configured when someone entered one (its default is just a hint).
    // Exception: the text model "OpenAI or own server" is usable with only an OpenAI key, which falls back to OpenAI's address.
    const hasAddress = !!cfg.baseUrl || (kind === "llm" && !!p.defaultBaseUrl && !!cfg.apiKey);
    const configured = (!p.needsKey || !!cfg.apiKey) && (!p.needsBaseUrl || hasAddress);
    return {
      id: p.id, name: p.name, notes: p.notes, diarization: p.diarization, needsKey: p.needsKey, needsBaseUrl: p.needsBaseUrl,
      configured, pricing: prices[p.id], defaultModel: p.defaultModel,
      ...(admin ? { hasKey: !!cfg.apiKey, baseUrl: cfg.baseUrl ?? p.defaultBaseUrl ?? "", model: cfg.model ?? "" } : {}),
    };
  });
}

export const GET = route(async (_req, _p, user: User) => ({
  stt: { selected: effectiveProvider("stt", user.id), household_default: getSetting("stt.provider") ?? "mock", providers: describe("stt", sttList(), sttPricing, user.role === "admin") },
  llm: { selected: effectiveProvider("llm", user.id), household_default: getSetting("llm.provider") ?? "mock", providers: describe("llm", llmList(), llmPricing, user.role === "admin") },
}));

const Cfg = z.object({ apiKey: z.string().max(500).nullable().optional(), baseUrl: z.string().max(300).url().or(z.literal("")).optional(), model: z.string().max(100).optional() });
const Input = z.object({
  stt_provider: z.string().optional(), llm_provider: z.string().optional(),       // my own choice
  default_stt_provider: z.string().optional(), default_llm_provider: z.string().optional(), // household default (admin)
  stt: z.record(z.string(), Cfg).optional(), llm: z.record(z.string(), Cfg).optional(),      // keys and URLs (admin)
});

export const PUT = route(async (req, _p, user: User) => {
  const i = await body(req, Input);
  const adminOnly = i.stt || i.llm || i.default_stt_provider || i.default_llm_provider;
  if (adminOnly) requireAdmin(user);
  const stt = (id?: string) => { if (id !== undefined && !isSttProvider(id)) throw new HttpError(400, "Unknown transcription provider"); };
  const llm = (id?: string) => { if (id !== undefined && !isLlmProvider(id)) throw new HttpError(400, "Unknown model provider"); };
  stt(i.stt_provider); stt(i.default_stt_provider); llm(i.llm_provider); llm(i.default_llm_provider);
  Object.keys(i.stt ?? {}).forEach(stt); Object.keys(i.llm ?? {}).forEach(llm);

  for (const [id, cfg] of Object.entries(i.stt ?? {})) writeProviderCfg("stt", id, cfg);
  for (const [id, cfg] of Object.entries(i.llm ?? {})) writeProviderCfg("llm", id, cfg);
  if (i.default_stt_provider) setSetting("stt.provider", i.default_stt_provider);
  if (i.default_llm_provider) setSetting("llm.provider", i.default_llm_provider);
  if (i.stt_provider) setUserProvider("stt", user.id, i.stt_provider);
  if (i.llm_provider) setUserProvider("llm", user.id, i.llm_provider);
  return { ok: true };
});
