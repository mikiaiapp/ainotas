// Text models for summary, mind map, tasks and chat. Selectable like the transcription providers.
import type { ProviderCfg } from "../settings";

export type LlmProvider = {
  id: string; name: string; notes: string; needsKey: boolean; needsBaseUrl: boolean; defaultModel: string; defaultBaseUrl?: string;
  chat: (system: string, user: string, cfg: ProviderCfg) => Promise<string>;
};

const need = (v: string | undefined, what: string) => { if (!v) throw new Error(`Falta ${what} en los ajustes del modelo`); return v; };
async function check(res: Response, who: string) {
  if (!res.ok) throw new Error(`${who} respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

export const llmProviders: Record<string, LlmProvider> = {
  mock: {
    id: "mock", name: "Demo (sin clave)", notes: "Genera notas de ejemplo a partir de la transcripción, sin IA real.", needsKey: false, needsBaseUrl: false, defaultModel: "demo",
    async chat(system, user) {
      const ids = [...user.matchAll(/^\[(\S+) [\d:]+ ([^\]]+)\]/gm)];
      const first = ids[0]?.[1], second = ids[1]?.[1];
      if (system.includes('"answer"')) {
        const found = user.toLowerCase().includes("beta");
        return JSON.stringify({ answer: found ? "La beta se lanza el 15 de enero." : "No encuentro eso en esta reunión.", citations: found && second ? [second] : [] });
      }
      return JSON.stringify({
        title: "Planificación del trimestre",
        summary: [{ heading: "Resumen", bullets: ["Se cierra el plan del trimestre.", "Beta el 15 de enero con diez clientes piloto."] }, { heading: "Próximos pasos", bullets: ["Comparativa de proveedores el viernes."] }],
        key_ideas: [{ text: "Beta el 15 de enero", segment_id: second }, { text: "Flujo de grabación antes de Navidad", segment_id: ids[2]?.[1] }],
        mind_map: { text: "Trimestre", children: [{ text: "Lanzamiento", children: [{ text: "Beta 15 de enero" }] }, { text: "Presupuesto", children: [{ text: "Coste por minuto" }] }] },
        tasks: [{ text: "Preparar la comparativa de proveedores", speaker_label: ids[4]?.[2] ?? ids[1]?.[2], segment_id: ids[5]?.[1] ?? first, due_on: "2026-12-04" }],
      });
    },
  },

  anthropic: {
    id: "anthropic", name: "Anthropic (Claude)", notes: "Recomendado para resumen y tareas con transcripciones largas.", needsKey: true, needsBaseUrl: false, defaultModel: "claude-sonnet-5-5",
    async chat(system, user, cfg) {
      const res = await check(await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": need(cfg.apiKey, "la clave API"), "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: cfg.model || "claude-sonnet-5-5", max_tokens: 4096, system, messages: [{ role: "user", content: user }] }),
      }), "Anthropic");
      const j = (await res.json()) as { content?: { type: string; text?: string }[] };
      return (j.content ?? []).map((b) => (b.type === "text" ? b.text ?? "" : "")).join("");
    },
  },

  openai_compatible: {
    id: "openai_compatible", name: "OpenAI o servidor propio (Ollama, LM Studio...)", notes: "Para OpenAI deja la URL por defecto. Para Ollama en tu red: http://IP:11434/v1 y el nombre del modelo.",
    needsKey: false, needsBaseUrl: true, defaultModel: "gpt-4o-mini", defaultBaseUrl: "https://api.openai.com/v1",
    async chat(system, user, cfg) {
      const base = (cfg.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await check(await fetch(`${base}/chat/completions`, {
        method: "POST", headers: { "content-type": "application/json", ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
        body: JSON.stringify({ model: cfg.model || "gpt-4o-mini", messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      }), "El modelo");
      const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return j.choices?.[0]?.message?.content ?? "";
    },
  },
};

export const llmList = () => Object.values(llmProviders);
export const isLlmProvider = (id: string) => id in llmProviders;
