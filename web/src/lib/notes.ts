// Prompts and validation for the notes (summary, key ideas, mind map, tasks) and for Ask.
import { z } from "zod";
import { llmProviders } from "./llm";
import { effectiveProvider, readProviderCfg } from "./settings";

async function chatJson<T extends z.ZodType>(system: string, user: string, schema: T, userId: string): Promise<z.infer<T>> {
  const id = effectiveProvider("llm", userId);
  const provider = llmProviders[id] ?? llmProviders.mock;
  const cfg = readProviderCfg("llm", provider.id);
  const sys = `${system}\nResponde SOLO con JSON válido, sin texto adicional ni bloques de código.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = (await provider.chat(sys, attempt === 0 ? user : `${user}\n\nTu respuesta anterior no era JSON válido. Devuelve solo el JSON.`, cfg)).trim();
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b < 0) continue;
    try {
      const parsed = schema.safeParse(JSON.parse(text.slice(a, b + 1)));
      if (parsed.success) return parsed.data;
    } catch { /* retry once */ }
  }
  throw new Error("El modelo no devolvió JSON válido (dos intentos)");
}

export type MindNode = { text: string; children?: MindNode[] };
const mindNode: z.ZodType<MindNode> = z.lazy(() => z.object({ text: z.string(), children: z.array(mindNode).optional() }));

export const NotesSchema = z.object({
  title: z.string().max(120),
  summary: z.array(z.object({ heading: z.string(), bullets: z.array(z.string()) })),
  key_ideas: z.array(z.object({ text: z.string(), segment_id: z.string().optional() })),
  mind_map: mindNode,
  tasks: z.array(z.object({ text: z.string(), speaker_label: z.string().optional(), segment_id: z.string().optional(), due_on: z.string().optional() })),
});

/** transcript lines look like "[segment_id mm:ss Speaker label] text". Speaker labels are used verbatim. */
export const generateNotes = (transcript: string, templatePrompt: string, language: string, userId: string) => chatJson(
  `Eres un asistente que convierte transcripciones de reuniones en notas. Idioma de salida: ${language}. ` +
  `No inventes datos ni nombres: usa las etiquetas de hablante tal cual salen, salvo que alguien diga su nombre en voz alta. ` +
  `Si no hay tareas claras, devuelve una lista vacía. Instrucciones del formato: ${templatePrompt}\n` +
  `Estructura JSON: {"title": string, "summary": [{"heading": string, "bullets": string[]}], "key_ideas": [{"text": string, "segment_id": string}], ` +
  `"mind_map": {"text": string, "children": [...]}, "tasks": [{"text": string, "speaker_label": string, "segment_id": string, "due_on": "YYYY-MM-DD" opcional}]}`,
  `Transcripción:\n${transcript}`, NotesSchema, userId);

const AnswerSchema = z.object({ answer: z.string(), citations: z.array(z.string()) });
export const answerQuestion = (excerpts: string, question: string, userId: string) => chatJson(
  `Respondes preguntas sobre una reunión usando SOLO los fragmentos dados. Si la respuesta no está, di "No encuentro eso en esta reunión." con citations vacío. ` +
  `Cita los segment_id que usaste. Estructura: {"answer": string, "citations": string[]}`,
  `Fragmentos:\n${excerpts}\n\nPregunta: ${question}`, AnswerSchema, userId);
