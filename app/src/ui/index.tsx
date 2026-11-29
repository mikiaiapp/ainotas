import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { color, layout, radius, space, type } from "../theme";
import type { MindNode, Speaker } from "../data/types";

export const fmtTime = (totalS: number) => {
  const s = Math.max(0, Math.floor(totalS));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0"), rr = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
};
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

export function Button({ label, onPress, variant = "primary", loading, disabled, style }: {
  label: string; onPress?: () => void; variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const bg = variant === "primary" ? color.accent : variant === "danger" ? color.danger : variant === "secondary" ? color.surface : "transparent";
  const fg = variant === "primary" || variant === "danger" ? color.onAccent : color.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, borderColor: variant === "secondary" ? color.border : "transparent", opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : null}
      <Text style={[type.base, { color: fg, fontWeight: "600" }]}>{label}</Text>
    </Pressable>
  );
}

export function RecordButton({ state, onPress }: { state: "idle" | "recording" | "paused"; onPress: () => void }) {
  const label = state === "idle" ? "Empezar a grabar" : state === "recording" ? "Detener grabación" : "Reanudar grabación";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [s.rec, { transform: [{ scale: pressed ? 0.96 : 1 }], backgroundColor: state === "paused" ? color.bg : color.record, borderColor: color.record }]}>
      {state === "recording" ? <View style={s.stopSq} /> : state === "paused" ? <View style={s.resumeTri} /> : <View style={s.micDot} />}
    </Pressable>
  );
}

export function Chip({ text, tone = "neutral" }: { text: string; tone?: "neutral" | "warning" | "danger" | "success" }) {
  const fg = tone === "neutral" ? color.muted : color[tone];
  return <View style={[s.chip, { borderColor: fg }]}><Text style={[type.xs, { color: fg }]}>{text}</Text></View>;
}

export const speakerName = (sp?: Speaker) => sp?.displayName ?? sp?.label ?? "Hablante";
export const speakerColor = (speakers: Speaker[], id: string) =>
  color.speakers[Math.max(0, speakers.findIndex((x) => x.id === id)) % color.speakers.length];

export function SpeakerChip({ speakers, id }: { speakers: Speaker[]; id: string }) {
  const sp = speakers.find((x) => x.id === id);
  const c = speakerColor(speakers, id);
  return <Text style={[type.sm, { color: c, fontWeight: "700" }]}>{speakerName(sp)}</Text>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <View accessibilityRole="tablist" style={s.tabs}>
      {tabs.map((t) => (
        <Pressable key={t.id} accessibilityRole="tab" accessibilityState={{ selected: value === t.id }} onPress={() => onChange(t.id)}
          style={[s.tab, value === t.id && { borderBottomColor: color.accent }]}>
          <Text style={[type.sm, { color: value === t.id ? color.accent : color.muted, fontWeight: "600" }]}>{t.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function EmptyState({ title, help, action }: { title: string; help?: string; action?: React.ReactNode }) {
  return (
    <View style={s.empty}>
      <Text style={[type.lg, { color: color.text, textAlign: "center" }]}>{title}</Text>
      {help ? <Text style={[type.sm, { color: color.muted, textAlign: "center" }]}>{help}</Text> : null}
      {action}
    </View>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <View accessibilityLabel="Cargando" style={{ gap: space[2] }}>
      {Array.from({ length: lines }).map((_, i) => (
        <View key={i} style={{ height: 14, borderRadius: radius.sm, backgroundColor: color.surface, width: i === lines - 1 ? "60%" : "100%" }} />
      ))}
    </View>
  );
}

export function MindMapTree({ node, depth = 0 }: { node: MindNode; depth?: number }) {
  const [open, setOpen] = useState(depth < 2);
  const has = !!node.children?.length;
  return (
    <View style={{ marginLeft: depth ? space[4] : 0 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: has ? open : undefined }}
        onPress={() => has && setOpen(!open)} style={[s.node, depth === 0 && { backgroundColor: color.accent }]}>
        <Text style={[type.sm, { color: depth === 0 ? color.onAccent : color.text, fontWeight: depth < 2 ? "700" : "400" }]}>
          {has ? (open ? "▾ " : "▸ ") : "• "}{node.text}
        </Text>
      </Pressable>
      {open && node.children?.map((c, i) => <MindMapTree key={i} node={c} depth={depth + 1} />)}
    </View>
  );
}

export const screenStyle = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bg },
  content: { padding: space[4], gap: space[3], width: "100%", maxWidth: layout.contentMax, alignSelf: "center" },
  h1: { ...type.xl, color: color.text },
  h2: { ...type.lg, color: color.text },
  body: { ...type.base, color: color.text },
  muted: { ...type.sm, color: color.muted },
  card: { backgroundColor: color.surface, borderRadius: radius.md, padding: space[4], gap: space[2], borderWidth: 1, borderColor: color.border },
});

const s = StyleSheet.create({
  btn: { minHeight: layout.touchMin, paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, flexDirection: "row", gap: space[2], alignItems: "center", justifyContent: "center" },
  rec: { width: layout.recordButton, height: layout.recordButton, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", borderWidth: 3 },
  stopSq: { width: 26, height: 26, borderRadius: 4, backgroundColor: color.onRecord },
  micDot: { width: 26, height: 26, borderRadius: radius.pill, backgroundColor: color.onRecord },
  resumeTri: { width: 0, height: 0, borderLeftWidth: 22, borderTopWidth: 14, borderBottomWidth: 14, borderLeftColor: color.record, borderTopColor: "transparent", borderBottomColor: "transparent", marginLeft: 6 },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2, alignSelf: "flex-start" },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: color.border },
  tab: { flex: 1, minHeight: layout.touchMin, alignItems: "center", justifyContent: "center", borderBottomWidth: 3, borderBottomColor: "transparent" },
  empty: { alignItems: "center", gap: space[3], padding: space[6] },
  node: { paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: radius.sm, alignSelf: "flex-start", minHeight: 36, justifyContent: "center" },
});
