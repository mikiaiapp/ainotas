// Shapes the app works with. The client (api.ts) maps the server's snake_case answers into these.
export type Status = "recording" | "uploading" | "uploaded" | "processing" | "ready" | "failed";

export type Me = { id: string; email: string; name: string; role: "admin" | "member" };

export type Speaker = { id: string; label: string; displayName?: string };
export type Segment = { id: string; seq: number; startMs: number; endMs: number; speakerId: string | null; text: string };
export type MindNode = { text: string; children?: MindNode[] };
export type ActionItem = { id: string; speakerId: string | null; text: string; dueOn: string | null; done: boolean; startMs: number | null };
export type SummarySection = { heading: string; bullets: string[] };
export type Citation = { segmentId: string; startMs: number };
export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; citations: Citation[] };

export type Run = { id: string; provider: string; model: string | null; status: "queued" | "running" | "done" | "failed"; error: string | null; elapsedMs: number | null; segmentCount: number | null; createdAt: string };

export type RecordingListItem = { id: string; title: string; startedAt: string; durationS: number | null; status: Status };
export type Recording = RecordingListItem & {
  failureReason: string | null; templateId: string | null; currentRunId: string | null; language: string | null;
  speakers: Speaker[]; segments: Segment[]; summary: SummarySection[]; keyIdeas: { text: string; startMs: number | null }[];
  mindMap: MindNode | null; tasks: ActionItem[]; chat: ChatMessage[]; chatThreadId: string | null; runs: Run[];
};

export type Template = { id: string; name: string; category: string; isBuiltin: boolean };

export type Tier = "free" | "free_credit" | "free_limited" | "paid";
export type Pricing = { tier: Tier; summary: string; url: string; checked: string; unconfirmed?: string };
export type ProviderInfo = {
  id: string; name: string; notes: string; diarization?: boolean; needsKey: boolean; needsBaseUrl: boolean; configured: boolean;
  pricing: Pricing; defaultModel: string; hasKey?: boolean; baseUrl?: string; model?: string;
};
export type ProviderGroup = { selected: string; household_default: string; providers: ProviderInfo[] };
export type SettingsData = { stt: ProviderGroup; llm: ProviderGroup };

export type ShareOptions = { summary: boolean; transcript: boolean; mindmap: boolean; tasks: boolean; audio: boolean; expires: "never" | "24h" | "7d" | "30d" };
export type ShareStatus = { id: string; options: Omit<ShareOptions, "expires">; expiresAt: string | null; createdAt: string };
