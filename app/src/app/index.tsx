// S02 Home / recordings list, S04 import audio
import * as DocumentPicker from "expo-document-picker";
import { Link, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { uploadAudio, useRecordings } from "../data/api";
import { color, layout, radius, space, type } from "../theme";
import { Button, Chip, EmptyState, RecordButton, Skeleton, fmtDate, fmtTime, screenStyle } from "../ui";
import { ErrorBanner } from "../ui/extras";

export default function Home() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => { const t = setTimeout(() => setSearch(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, error, loading, reload } = useRecordings(search);
  const [importing, setImporting] = useState<number | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const importAudio = async () => {
    setImportError(null);
    try {
      const pick = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true, multiple: false });
      if (pick.canceled || !pick.assets[0]) return;
      setImporting(0);
      const id = await uploadAudio({ uri: pick.assets[0].uri }, (f) => setImporting(f));
      router.push(`/recording/${id}`);
    } catch (e) { setImportError(e instanceof Error ? e.message : "No se pudo importar el audio."); }
    finally { setImporting(null); }
  };

  return (
    <View style={screenStyle.page}>
      <View style={[screenStyle.content, { flex: 1, paddingBottom: 0 }]}>
        <TextInput accessibilityLabel="Buscar en tus grabaciones" placeholder="Buscar en títulos y transcripciones" placeholderTextColor={color.muted} value={q} onChangeText={setQ}
          style={{ ...type.base, color: color.text, borderWidth: 1, borderColor: color.borderInput, borderRadius: radius.md, minHeight: layout.touchMin, paddingHorizontal: space[3] }} />
        <ErrorBanner message={error ?? importError} onRetry={error ? reload : undefined} />
        {importing !== null ? <Text style={screenStyle.muted}>Subiendo audio… {Math.round(importing * 100)}%</Text> : null}
        {loading && !data ? <Skeleton lines={4} /> : null}
        <FlatList
          data={data ?? []} keyExtractor={(r) => r.id} contentContainerStyle={{ gap: space[2], paddingBottom: 170 }}
          ListEmptyComponent={loading ? undefined : search ? <EmptyState title="Sin resultados" help="Prueba con otra palabra." />
            : <EmptyState title="Aún no hay grabaciones" help="Pulsa el botón rojo para grabar tu primera reunión, o importa un audio." />}
          renderItem={({ item }) => (
            <Link href={`/recording/${item.id}`} asChild>
              <Pressable accessibilityRole="link" accessibilityLabel={`${item.title}, ${item.durationS ? fmtTime(item.durationS) : "sin duración"}`}
                style={({ pressed }) => [screenStyle.card, { opacity: pressed ? 0.85 : 1, minHeight: layout.touchMin }]}>
                <Text style={[type.base, { color: color.text, fontWeight: "600" }]} numberOfLines={1}>{item.title}</Text>
                <View style={{ flexDirection: "row", gap: space[2], alignItems: "center", flexWrap: "wrap" }}>
                  <Text style={screenStyle.muted}>{fmtDate(item.startedAt)}{item.durationS ? ` · ${fmtTime(item.durationS)}` : ""}</Text>
                  {item.status === "processing" || item.status === "uploaded" ? <Chip text="Procesando" tone="warning" /> : null}
                  {item.status === "uploading" ? <Chip text="Subiendo" tone="warning" /> : null}
                  {item.status === "failed" ? <Chip text="Error" tone="danger" /> : null}
                </View>
              </Pressable>
            </Link>
          )}
        />
      </View>
      <View style={{ position: "absolute", bottom: space[4], left: 0, right: 0, alignItems: "center", gap: space[2] }}>
        <RecordButton state="idle" onPress={() => router.push("/record")} />
        <View style={{ flexDirection: "row", gap: space[2], alignItems: "center" }}>
          <Button label="Importar audio" variant="ghost" onPress={importAudio} disabled={importing !== null} />
          <Button label="Ajustes" variant="ghost" onPress={() => router.push("/settings")} />
          <Button label="Reloj" variant="ghost" onPress={() => router.push("/watch")} />
        </View>
      </View>
    </View>
  );
}
