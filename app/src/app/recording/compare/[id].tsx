// S17 Compare transcriptions: run the same audio through another provider and pick the better one.
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { startRun, useRecording, useRun, useRunTranscript, useSettings } from "../../../data/api";
import type { Run, Segment, Speaker } from "../../../data/types";
import { color, radius, space, type } from "../../../theme";
import { Button, Chip, EmptyState, Skeleton, fmtTime, screenStyle, speakerName } from "../../../ui";
import { ErrorBanner, TierBadge } from "../../../ui/extras";

const secs = (ms: number | null) => (ms === null ? "—" : ms < 1000 ? "<1 s" : `${Math.round(ms / 1000)} s`);

function Column({ title, speakers, segments }: { title: string; speakers: Speaker[]; segments: Segment[] }) {
  const name = (id: string | null) => speakerName(speakers.find((s) => s.id === id));
  return (
    <View style={{ flex: 1, minWidth: 260, gap: space[2] }}>
      <Text style={screenStyle.h2}>{title}</Text>
      {segments.length === 0 ? <Text style={screenStyle.muted}>Sin texto.</Text> : segments.map((g) => (
        <View key={g.id} style={{ gap: 2 }}>
          <Text style={[type.xs, { color: color.muted }]}>{fmtTime(g.startMs / 1000)} · {g.speakerId ? name(g.speakerId) : "—"}</Text>
          <Text style={screenStyle.body}>{g.text}</Text>
        </View>
      ))}
    </View>
  );
}

export default function Compare() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const wide = useWindowDimensions().width >= 760;
  const { data: rec, error, reload } = useRecording(id);
  const { data: settings } = useSettings();
  const [picked, setPicked] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const current = rec?.runs.find((r) => r.id === rec.currentRunId) ?? null;
  const other = useRunTranscript(id, picked && picked !== rec?.currentRunId ? picked : null);
  const cur = useRunTranscript(id, rec?.currentRunId ?? null);
  const guard = async (fn: () => Promise<unknown>) => { setActionError(null); setBusy(true); try { await fn(); } catch (e) { setActionError(e instanceof Error ? e.message : "No se pudo completar la acción."); } finally { setBusy(false); } };

  if (!rec) return <View style={screenStyle.page}><View style={screenStyle.content}>{error ? <ErrorBanner message={error} onRetry={reload} /> : <Skeleton lines={4} />}</View></View>;
  const available = (settings?.stt.providers ?? []).filter((p) => p.configured);
  const label = (r: Run) => settings?.stt.providers.find((p) => p.id === r.provider)?.name ?? r.provider;

  return (
    <ScrollView style={screenStyle.page} contentContainerStyle={screenStyle.content}>
      <Text style={screenStyle.h2}>Probar otro proveedor</Text>
      <Text style={screenStyle.muted}>Transcribe el mismo audio con otro proveedor y compara. No se cambia nada hasta que pulses "Usar esta".</Text>
      <ErrorBanner message={actionError} />
      <View style={{ gap: space[2] }}>
        {available.map((p) => (
          <View key={p.id} style={[screenStyle.card, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space[2] }]}>
            <View style={{ flex: 1, gap: space[1] }}>
              <Text style={[type.base, { color: color.text, fontWeight: "600" }]}>{p.name}</Text>
              <View style={{ flexDirection: "row", gap: space[2], flexWrap: "wrap" }}><TierBadge tier={p.pricing.tier} />{p.diarization ? <Chip text="Separa hablantes" tone="neutral" /> : <Chip text="Sin separar hablantes" tone="warning" />}</View>
            </View>
            <Button label="Transcribir" variant="secondary" disabled={busy} onPress={() => guard(() => startRun(id, p.id))} />
          </View>
        ))}
        {available.length === 0 ? <EmptyState title="Sin proveedores configurados" help="El administrador debe añadir una clave en Ajustes." /> : null}
      </View>

      <Text style={[screenStyle.h2, { marginTop: space[4] }]}>Transcripciones de esta grabación</Text>
      {rec.runs.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" onPress={() => setPicked(r.id)} style={[screenStyle.card, picked === r.id && { borderColor: color.accent }]}>
          <View style={{ flexDirection: "row", gap: space[2], alignItems: "center", flexWrap: "wrap" }}>
            <Text style={[type.base, { color: color.text, fontWeight: "600" }]}>{label(r)}</Text>
            {r.id === rec.currentRunId ? <Chip text="En uso" tone="success" /> : null}
            {r.status === "queued" || r.status === "running" ? <Chip text="En curso" tone="warning" /> : null}
            {r.status === "failed" ? <Chip text="Falló" tone="danger" /> : null}
          </View>
          <Text style={screenStyle.muted}>{r.status === "done" ? `${r.segmentCount} fragmentos · ${secs(r.elapsedMs)}` : r.status === "failed" ? r.error ?? "Error" : "Procesando…"}{r.model ? ` · ${r.model}` : ""}</Text>
          {r.status === "done" && r.id !== rec.currentRunId ? <Button label="Usar esta transcripción" disabled={busy} onPress={() => guard(async () => { await useRun(id, r.id); router.replace(`/recording/${id}`); })} /> : null}
        </Pressable>
      ))}

      {picked && picked !== rec.currentRunId ? (
        <View style={{ flexDirection: wide ? "row" : "column", gap: space[4], borderTopWidth: 1, borderTopColor: color.border, paddingTop: space[4] }}>
          {current ? <Column title={`En uso: ${label(current)}`} speakers={cur.data?.speakers ?? []} segments={cur.data?.segments ?? []} /> : null}
          <Column title={`Comparada: ${label(rec.runs.find((r) => r.id === picked)!)}`} speakers={other.data?.speakers ?? []} segments={other.data?.segments ?? []} />
        </View>
      ) : null}
      <View style={{ height: radius.lg }} />
    </ScrollView>
  );
}
