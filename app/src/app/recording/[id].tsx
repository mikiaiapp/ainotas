// S05 processing, S06 summary, S07 transcript, S08 mind map, S09 tasks, S10 ask, S11 template picker
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { ask, deleteRecording, renameSpeaker, resummarize, retryProcessing, setTaskDone, useAudioUrl, useRecording, useTemplates } from "../../data/api";
import { color, layout, radius, space, type } from "../../theme";
import { Button, EmptyState, MindMapTree, Skeleton, SpeakerChip, Tabs, fmtDate, fmtTime, screenStyle, speakerName } from "../../ui";
import { ErrorBanner } from "../../ui/extras";

type Tab = "summary" | "transcript" | "map" | "tasks" | "ask";
const TABS: { id: Tab; label: string }[] = [
  { id: "summary", label: "Resumen" }, { id: "transcript", label: "Texto" }, { id: "map", label: "Mapa" },
  { id: "tasks", label: "Tareas" }, { id: "ask", label: "Preguntar" },
];

export default function RecordingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data: rec, error, loading, reload } = useRecording(id);
  const { data: templates } = useTemplates();
  const [tab, setTab] = useState<Tab>("summary");
  const [showTemplates, setShowTemplates] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const ready = rec?.status === "ready";
  const audioUrl = useAudioUrl(id, ready);
  const player = useAudioPlayer(audioUrl ?? undefined);
  const st = useAudioPlayerStatus(player);
  const pos = st.currentTime ?? 0;
  const total = (st.duration && st.duration > 0 ? st.duration : rec?.durationS) ?? 0;

  const guard = async (fn: () => Promise<unknown>) => { setActionError(null); try { await fn(); } catch (e) { setActionError(e instanceof Error ? e.message : "No se pudo completar la acción."); } };
  const seek = (ms: number | null) => { if (ms === null || !audioUrl) return; player.seekTo(ms / 1000); player.play(); };

  if (loading && !rec) return <View style={screenStyle.page}><View style={screenStyle.content}><Skeleton lines={5} /></View></View>;
  if (!rec) return <EmptyState title="No encontramos esta grabación" help={error ?? "Puede que se haya borrado."} action={<Button label="Volver" onPress={() => router.replace("/")} />} />;

  const activeSeg = rec.segments.filter((g) => g.startMs <= pos * 1000).pop();
  const send = async (text: string) => {
    if (!text.trim() || pending) return;
    setPending(text.trim()); setQuestion("");
    await guard(() => ask(rec.id, text.trim(), rec.chatThreadId));
    setPending(null);
  };

  return (
    <View style={screenStyle.page}>
      <Stack.Screen options={{ title: rec.title, headerRight: () => ready ? <Button label="Compartir" variant="ghost" onPress={() => router.push(`/share/${rec.id}`)} /> : null }} />
      <Text style={[screenStyle.muted, { paddingHorizontal: space[4], paddingTop: space[3] }]}>{fmtDate(rec.startedAt)}{rec.durationS ? ` · ${fmtTime(rec.durationS)}` : ""}</Text>

      {rec.status === "failed" ? (
        <View style={screenStyle.content}>
          <ErrorBanner message={rec.failureReason ?? "No se pudo procesar la grabación."} />
          <Button label="Reintentar" onPress={() => guard(() => retryProcessing(rec.id))} />
          <Button label="Volver" variant="secondary" onPress={() => router.replace("/")} />
        </View>
      ) : !ready ? (
        <View style={[screenStyle.content, { gap: space[4] }]}>
          <Text style={screenStyle.h2}>Procesando tu grabación</Text>
          <Text style={screenStyle.muted}>Estamos transcribiendo y preparando las notas. Puedes salir de esta pantalla; el estado se actualiza solo.</Text>
          <Skeleton lines={5} />
        </View>
      ) : (
        <>
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
          <ScrollView contentContainerStyle={[screenStyle.content, { paddingBottom: 130 }]}>
            <ErrorBanner message={actionError ?? error} onRetry={error ? reload : undefined} />

            {tab === "summary" && (
              <>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={screenStyle.muted}>Formato: {templates?.find((t) => t.id === rec.templateId)?.name ?? "Reunión general"}</Text>
                  <Button label="Cambiar formato" variant="ghost" onPress={() => setShowTemplates(!showTemplates)} />
                </View>
                {showTemplates && (templates ?? []).map((t) => (
                  <Pressable key={t.id} accessibilityRole="button" onPress={() => { setShowTemplates(false); void guard(() => resummarize(rec.id, t.id)); }}
                    style={[screenStyle.card, t.id === rec.templateId && { borderColor: color.accent }]}>
                    <Text style={[type.base, { color: color.text, fontWeight: "600" }]}>{t.name}</Text>
                  </Pressable>
                ))}
                {rec.keyIdeas.length > 0 && (
                  <View style={[screenStyle.card, { backgroundColor: color.accentSoft, borderColor: color.accentSoft }]}>
                    <Text style={[screenStyle.h2, { color: color.onAccentSoft }]}>Ideas principales</Text>
                    {rec.keyIdeas.map((k, i) => (
                      <Pressable key={i} accessibilityRole="button" onPress={() => { seek(k.startMs); setTab("transcript"); }}>
                        <Text style={[type.base, { color: color.onAccentSoft }]}>• {k.text}{k.startMs !== null ? `  ${fmtTime(k.startMs / 1000)}` : ""}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {rec.summary.map((sec) => (
                  <View key={sec.heading} style={{ gap: space[1] }}>
                    <Text style={screenStyle.h2}>{sec.heading}</Text>
                    {sec.bullets.map((b, i) => <Text key={i} style={screenStyle.body}>• {b}</Text>)}
                  </View>
                ))}
                {!confirmDelete ? (
                  <Button label="Eliminar grabación" variant="ghost" onPress={() => setConfirmDelete(true)} />
                ) : (
                  <View style={screenStyle.card}>
                    <Text style={screenStyle.body}>Se borrarán el audio, la transcripción y los enlaces compartidos. No se puede deshacer.</Text>
                    <Button label="Sí, eliminar" variant="danger" onPress={() => guard(async () => { await deleteRecording(rec.id); router.replace("/"); })} />
                    <Button label="Cancelar" variant="ghost" onPress={() => setConfirmDelete(false)} />
                  </View>
                )}
              </>
            )}

            {tab === "transcript" && (rec.segments.length === 0
              ? <EmptyState title="No se detectó voz" help="Comprueba el micrófono y vuelve a grabar." />
              : <>
                <View style={{ flexDirection: "row", gap: space[2], flexWrap: "wrap", alignItems: "center" }}>
                  {rec.speakers.map((sp) => renaming === sp.id ? (
                    <TextInput key={sp.id} autoFocus accessibilityLabel={`Nuevo nombre para ${sp.label}`} value={draft} onChangeText={setDraft}
                      onSubmitEditing={() => { const d = draft.trim(); setRenaming(null); void guard(() => renameSpeaker(sp.id, d)); }}
                      onBlur={() => setRenaming(null)}
                      style={{ ...type.sm, color: color.text, borderWidth: 1, borderColor: color.accent, borderRadius: radius.md, minHeight: 36, paddingHorizontal: space[2], minWidth: 120 }} />
                  ) : (
                    <Pressable key={sp.id} accessibilityRole="button" accessibilityLabel={`Renombrar ${speakerName(sp)}`}
                      onPress={() => { setRenaming(sp.id); setDraft(sp.displayName ?? ""); }}
                      style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: space[2], borderRadius: radius.pill, borderWidth: 1, borderColor: color.border }}>
                      <SpeakerChip speakers={rec.speakers} id={sp.id} />
                    </Pressable>
                  ))}
                </View>
                <Button label="Probar otro proveedor de transcripción" variant="secondary" onPress={() => router.push(`/recording/compare/${rec.id}`)} />
                {rec.segments.map((g) => (
                  <Pressable key={g.id} accessibilityRole="button" accessibilityLabel={`Ir a ${fmtTime(g.startMs / 1000)}`} onPress={() => seek(g.startMs)}
                    style={[{ padding: space[3], borderRadius: radius.md, gap: space[1], minHeight: layout.touchMin }, activeSeg?.id === g.id && { backgroundColor: color.accentSoft }]}>
                    <View style={{ flexDirection: "row", gap: space[2] }}>
                      <Text style={[type.xs, { color: color.muted }]}>{fmtTime(g.startMs / 1000)}</Text>
                      {g.speakerId ? <SpeakerChip speakers={rec.speakers} id={g.speakerId} /> : null}
                    </View>
                    <Text style={screenStyle.body}>{g.text}</Text>
                  </Pressable>
                ))}
              </>)}

            {tab === "map" && (rec.mindMap ? <MindMapTree node={rec.mindMap} /> : <EmptyState title="Mapa no disponible" help="Aún no se ha generado." />)}

            {tab === "tasks" && (rec.tasks.length === 0
              ? <EmptyState title="No se detectaron tareas" help="Si había tareas, prueba el formato Solo tareas." />
              : [...rec.speakers.filter((sp) => rec.tasks.some((t) => t.speakerId === sp.id)).map((sp) => sp.id), ...(rec.tasks.some((t) => !t.speakerId) ? [null] : [])].map((sid) => (
                <View key={sid ?? "none"} style={{ gap: space[1] }}>
                  <Text style={screenStyle.h2}>{sid ? <SpeakerChip speakers={rec.speakers} id={sid} /> : "Sin asignar"} ({rec.tasks.filter((t) => (t.speakerId ?? null) === sid).length})</Text>
                  {rec.tasks.filter((t) => (t.speakerId ?? null) === sid).map((t) => (
                    <View key={t.id} style={{ flexDirection: "row", gap: space[3], alignItems: "flex-start", minHeight: layout.touchMin }}>
                      <Pressable accessibilityRole="checkbox" accessibilityLabel={t.text} accessibilityState={{ checked: t.done }} onPress={() => guard(() => setTaskDone(t.id, !t.done))}
                        style={{ width: layout.touchMin, height: layout.touchMin, alignItems: "center", justifyContent: "center" }}>
                        <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: color.borderInput, backgroundColor: t.done ? color.accent : color.bg, alignItems: "center", justifyContent: "center" }}>
                          {t.done ? <Text style={{ color: color.onAccent, fontSize: 14 }}>✓</Text> : null}
                        </View>
                      </Pressable>
                      <Pressable style={{ flex: 1, paddingVertical: space[3] }} onPress={() => { seek(t.startMs); setTab("transcript"); }}>
                        <Text style={[screenStyle.body, t.done && { textDecorationLine: "line-through", color: color.muted }]}>{t.text}</Text>
                        {t.dueOn ? <Text style={screenStyle.muted}>Para el {fmtDate(t.dueOn)}</Text> : null}
                      </Pressable>
                    </View>
                  ))}
                </View>
              )))}

            {tab === "ask" && (
              <>
                {rec.chat.length === 0 && !pending && (
                  <EmptyState title="Pregunta sobre esta reunión" help="Por ejemplo:" action={
                    <View style={{ gap: space[2] }}>
                      {["¿Cuándo es la beta?", "¿Quién tiene tareas?", "¿Qué se dijo del presupuesto?"].map((q) => <Button key={q} label={q} variant="secondary" onPress={() => send(q)} />)}
                    </View>} />
                )}
                {rec.chat.map((m) => (
                  <View key={m.id} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", gap: space[1],
                    backgroundColor: m.role === "user" ? color.accentSoft : color.surface, padding: space[3], borderRadius: radius.lg }}>
                    <Text style={[screenStyle.body, m.role === "user" && { color: color.onAccentSoft }]}>{m.content}</Text>
                    {m.citations.length > 0 && (
                      <View style={{ flexDirection: "row", gap: space[2], flexWrap: "wrap" }}>
                        {m.citations.map((c) => (
                          <Pressable key={c.segmentId} accessibilityRole="button" accessibilityLabel={`Escuchar el minuto ${fmtTime(c.startMs / 1000)}`} onPress={() => { seek(c.startMs); setTab("transcript"); }}
                            style={{ minHeight: 32, paddingHorizontal: space[3], justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: color.accent }}>
                            <Text style={[type.xs, { color: color.accent }]}>{fmtTime(c.startMs / 1000)}</Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
                {pending ? (
                  <>
                    <View style={{ alignSelf: "flex-end", maxWidth: "88%", backgroundColor: color.accentSoft, padding: space[3], borderRadius: radius.lg }}><Text style={[screenStyle.body, { color: color.onAccentSoft }]}>{pending}</Text></View>
                    <Text style={screenStyle.muted} accessibilityRole="alert">Pensando…</Text>
                  </>
                ) : null}
                <View style={{ flexDirection: "row", gap: space[2] }}>
                  <TextInput accessibilityLabel="Escribe tu pregunta" placeholder="Escribe tu pregunta" placeholderTextColor={color.muted} value={question} onChangeText={setQuestion}
                    onSubmitEditing={() => send(question)}
                    style={{ flex: 1, ...type.base, color: color.text, borderWidth: 1, borderColor: color.borderInput, borderRadius: radius.md, minHeight: layout.touchMin, paddingHorizontal: space[3] }} />
                  <Button label="Enviar" onPress={() => send(question)} disabled={!!pending} />
                </View>
              </>
            )}
          </ScrollView>

          <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: color.bg, borderTopWidth: 1, borderTopColor: color.border, padding: space[3], flexDirection: "row", alignItems: "center", gap: space[3] }}>
            <Button label={st.playing ? "Pausa" : "Reproducir"} variant="secondary" disabled={!audioUrl} onPress={() => (st.playing ? player.pause() : player.play())} />
            <View style={{ flex: 1, height: 6, backgroundColor: color.border, borderRadius: radius.pill }} accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: Math.round(total), now: Math.round(pos), text: `${fmtTime(pos)} de ${fmtTime(total)}` }}>
              <View style={{ width: `${total ? Math.min(100, (pos / total) * 100) : 0}%`, height: 6, backgroundColor: color.accent, borderRadius: radius.pill }} />
            </View>
            <Text style={[type.xs, { color: color.muted }]}>{fmtTime(pos)} / {fmtTime(total)}</Text>
          </View>
        </>
      )}
    </View>
  );
}
