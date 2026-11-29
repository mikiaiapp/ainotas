// S12 Share sheet. The public page S13 (/s/:token) is served by the server.
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, ScrollView, Share, Switch, Text, View } from "react-native";
import { createShare, revokeShare, useRecording, useShareStatus } from "../../data/api";
import type { ShareOptions } from "../../data/types";
import { color, radius, space, type } from "../../theme";
import { Button, screenStyle } from "../../ui";
import { ErrorBanner } from "../../ui/extras";

const ROWS: { key: keyof Omit<ShareOptions, "expires">; label: string }[] = [
  { key: "summary", label: "Resumen" }, { key: "transcript", label: "Transcripción" }, { key: "mindmap", label: "Mapa mental" },
  { key: "tasks", label: "Tareas" }, { key: "audio", label: "Audio original" },
];
const EXPIRY: { id: ShareOptions["expires"]; label: string }[] = [
  { id: "never", label: "Nunca" }, { id: "24h", label: "24 horas" }, { id: "7d", label: "7 días" }, { id: "30d", label: "30 días" },
];

export default function ShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: rec } = useRecording(id);
  const { data: active, reload } = useShareStatus(id);
  const [opts, setOpts] = useState<ShareOptions>({ summary: true, transcript: true, mindmap: true, tasks: true, audio: false, expires: "7d" });
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!rec) return null;

  const run = async (fn: () => Promise<void>) => { setError(null); setBusy(true); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo completar la acción."); } finally { setBusy(false); } };
  const create = () => run(async () => { const r = await createShare(id, opts); setUrl(r.url); reload(); });
  const copy = () => run(async () => {
    if (!url) return;
    if (Platform.OS === "web") await globalThis.navigator?.clipboard?.writeText(url); else await Share.share({ message: url });
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  });
  const shown = active?.options ?? opts;

  return (
    <ScrollView style={screenStyle.page} contentContainerStyle={screenStyle.content}>
      <Text style={screenStyle.h2}>{rec.title}</Text>
      <Text style={screenStyle.muted}>Cualquiera con el enlace podrá verlo, sin cuenta. Elige qué incluir.</Text>
      <ErrorBanner message={error} />
      {ROWS.map((r) => (
        <View key={r.key} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 44 }}>
          <Text style={screenStyle.body}>{r.label}</Text>
          <Switch accessibilityLabel={r.label} value={shown[r.key]} disabled={!!active} onValueChange={(v) => setOpts({ ...opts, [r.key]: v })} />
        </View>
      ))}
      {opts.audio && !active && <Text style={[type.sm, { color: color.warning }]}>El audio incluye las voces de todos los participantes. Comparte solo si lo saben y están de acuerdo.</Text>}
      {!active && (
        <>
          <Text style={screenStyle.muted}>Caduca</Text>
          <View style={{ flexDirection: "row", gap: space[2], flexWrap: "wrap" }}>
            {EXPIRY.map((e) => (
              <Pressable key={e.id} accessibilityRole="button" accessibilityState={{ selected: opts.expires === e.id }} onPress={() => setOpts({ ...opts, expires: e.id })}
                style={{ minHeight: 44, paddingHorizontal: space[4], justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: opts.expires === e.id ? color.accent : color.border, backgroundColor: opts.expires === e.id ? color.accentSoft : color.bg }}>
                <Text style={[type.sm, { color: color.text }]}>{e.label}</Text>
              </Pressable>
            ))}
          </View>
          <Button label="Crear enlace" onPress={create} loading={busy} />
        </>
      )}
      {active && (
        <View style={screenStyle.card}>
          <Text style={screenStyle.body}>{active.expiresAt ? `Enlace activo hasta el ${new Date(active.expiresAt).toLocaleDateString("es-ES")}.` : "Enlace activo sin caducidad."}</Text>
          {url ? <Text selectable style={[type.sm, { color: color.text }]} accessibilityLabel="Enlace para compartir">{url}</Text>
            : <Text style={screenStyle.muted}>Por seguridad el enlace solo se muestra al crearlo. Si lo perdiste, deja de compartir y crea uno nuevo.</Text>}
          {url ? <Button label={copied ? "Copiado" : Platform.OS === "web" ? "Copiar enlace" : "Compartir enlace"} onPress={copy} /> : null}
          <Button label="Dejar de compartir" variant="danger" loading={busy} onPress={() => run(async () => { await revokeShare(active.id); setUrl(null); reload(); })} />
        </View>
      )}
    </ScrollView>
  );
}
