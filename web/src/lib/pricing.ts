// What each provider costs and what it gives for free, shown in the provider picker.
// These figures CHANGE and sources disagree: every entry has the date it was checked and the official page to confirm.
// Update this file (not the adapters) when a provider changes its plans.

export type Tier = "free" | "free_credit" | "free_limited" | "paid";
export type Pricing = { tier: Tier; summary: string; url: string; checked: string; unconfirmed?: string };

const CHECKED = "2026-11-29";

export const sttPricing: Record<string, Pricing> = {
  mock: { tier: "free", summary: "Gratis. Solo sirve para probar la instalación: no transcribe tu audio de verdad.", url: "", checked: CHECKED },
  assemblyai: {
    tier: "free_credit", checked: CHECKED, url: "https://www.assemblyai.com/pricing",
    summary: "Crédito gratuito único de 50 USD al crear la cuenta, sin tarjeta y sin caducidad. No se renueva cada mes; después es de pago por uso.",
    unconfirmed: "Las horas equivalentes que citan algunas páginas no coinciden entre sí; fíate del saldo en dólares.",
  },
  deepgram: {
    tier: "free_credit", checked: CHECKED, url: "https://deepgram.com/pricing",
    summary: "Crédito gratuito único de 200 USD al registrarte, sin tarjeta. Después, pago por uso: del orden de 0,004 a 0,008 USD por minuto según modo y fecha.",
    unconfirmed: "Una fuente dice que el crédito caduca al año; las demás, que no. Las tarifas por minuto varían según la fuente.",
  },
  openai: {
    tier: "paid", checked: CHECKED, url: "https://developers.openai.com/api/docs/models/gpt-4o-transcribe-diarize",
    summary: "De pago por uso, sin plan gratuito que haya podido confirmar. Estimación de terceros: unos 0,006 USD por minuto (el precio oficial está en tokens).",
    unconfirmed: "Una fuente indica que algunos modelos de transcripción se retirarán en febrero de 2027; no he podido verificarlo en la documentación de OpenAI.",
  },
  groq: {
    tier: "free_limited", checked: CHECKED, url: "https://console.groq.com/docs/rate-limits",
    summary: "Plan gratuito con límites: unos 7.200 segundos de audio por hora (2 h) y 28.800 por día (8 h), 20 peticiones por minuto y archivos de hasta 25 MB. Es el más generoso para uso doméstico.",
    unconfirmed: "Su documentación publica esos límites para el modelo, pero no deja del todo claro si son los del plan gratuito. Mira los de tu cuenta en la consola.",
  },
  elevenlabs: {
    tier: "free_limited", checked: CHECKED, url: "https://elevenlabs.io/pricing/api",
    summary: "Plan gratuito con pocas horas de API al mes y sin licencia de uso comercial. De pago: unos 0,20 a 0,22 USD por hora de audio.",
    unconfirmed: "Las horas gratuitas varían según la fuente (entre 2,5 h y 4,5 h) y los precios de los planes también.",
  },
  openai_compatible: {
    tier: "free", checked: CHECKED, url: "",
    summary: "Gratis: se ejecuta en tu propio servidor o red (por ejemplo, Whisper en el NAS). Sin límites de uso; el coste es tu hardware. Sin GPU puede tardar bastante más que la duración del audio.",
  },
};

export const llmPricing: Record<string, Pricing> = {
  mock: { tier: "free", summary: "Gratis. Genera notas de ejemplo, no resume de verdad.", url: "", checked: CHECKED },
  anthropic: {
    tier: "paid", checked: CHECKED, url: "https://www.anthropic.com/pricing",
    summary: "De pago por uso (por tokens). No he confirmado ningún plan gratuito de API.",
    unconfirmed: "Para una reunión de una hora el gasto de texto suele ser pequeño comparado con la transcripción, pero no lo he medido.",
  },
  openai_compatible: {
    tier: "free_limited", checked: CHECKED, url: "https://platform.openai.com/docs/pricing",
    summary: "Si apuntas a Ollama o LM Studio en tu red es gratis (usa tu hardware). Si usas OpenAI, es de pago por uso.",
  },
};
