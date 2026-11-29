// S03 Record: real microphone capture with expo-audio, then chunked upload. Untested on a real phone (see replica/handoff).
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { setWatchState, uploadAudio } from "../data/api";
import { color, space, type } from "../theme";
import { Button, RecordButton, fmtTime, screenStyle } from "../ui";
import { ErrorBanner } from "../ui/extras";

type Phase = "starting" | "recording" | "paused" | "uploading" | "error";

export default function Record() {
  const router = useRouter();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder);
  const [phase, setPhase] = useState<Phase>("starting");
  const [secs, setSecs] = useState(0);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const lastUri = useRef<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const perm = await AudioModule.requestRecordingPermissionsAsync();
        if (!perm.granted) { setError("Necesito permiso para usar el micrófono. Actívalo en los ajustes del teléfono."); setPhase("error"); return; }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setPhase("recording"); setWatchState("recording");
      } catch (e) {
        setError(e instanceof Error ? `No se pudo empezar a grabar: ${e.message}` : "No se pudo empezar a grabar."); setPhase("error");
      }
    })();
    return () => { setWatchState("idle"); };
  }, [recorder]);

  useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => setSecs((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const togglePause = () => {
    if (phase === "recording") { recorder.pause(); setPhase("paused"); setWatchState("paused"); }
    else if (phase === "paused") { recorder.record(); setPhase("recording"); setWatchState("recording"); }
  };

  const send = async (uri: string, durationS: number) => {
    setPhase("uploading"); setError(null); setProgress(0);
    try {
      const id = await uploadAudio({ uri, durationS }, setProgress);
      router.replace(`/recording/${id}`);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo subir la grabación."); setPhase("error"); }
  };

  const stop = async () => {
    setWatchState("idle");
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error("No se guardó el audio.");
      lastUri.current = uri;
      await send(uri, Math.max(secs, Math.round(rec.durationMillis / 1000)));
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar la grabación."); setPhase("error"); }
  };

  return (
    <View style={[screenStyle.page, { alignItems: "center", justifyContent: "center", gap: space[5], padding: space[5] }]}>
      <Text accessibilityLabel={`Tiempo de grabación ${fmtTime(secs)}`} style={[type.timer, { color: color.text }]}>{fmtTime(secs)}</Text>
      <Text style={screenStyle.muted}>
        {phase === "starting" ? "Preparando el micrófono…" : phase === "paused" ? "En pausa" : phase === "uploading" ? `Subiendo al servidor… ${Math.round(progress * 100)}%` : phase === "error" ? "No se pudo continuar" : "Grabando. Puedes bloquear la pantalla."}
      </Text>
      <ErrorBanner message={error} />
      {phase === "recording" || phase === "paused" ? (
        <>
          <View style={{ flexDirection: "row", gap: 3, height: 40, alignItems: "center" }} accessibilityElementsHidden>
            {Array.from({ length: 28 }).map((_, i) => (
              <View key={i} style={{ width: 4, borderRadius: 2, backgroundColor: phase === "paused" ? color.muted : color.accent, height: phase === "paused" ? 6 : 8 + ((i * 7 + secs * 5) % 26) }} />
            ))}
          </View>
          <RecordButton state="recording" onPress={stop} />
          <Button label={phase === "paused" ? "Reanudar" : "Pausa"} variant="secondary" onPress={togglePause} />
          <Text style={[screenStyle.muted, { textAlign: "center", maxWidth: 320 }]}>Avisa a los participantes de que se está grabando la conversación.</Text>
        </>
      ) : null}
      {phase === "error" ? (
        <View style={{ gap: space[2], alignItems: "center" }}>
          {lastUri.current ? <Button label="Reintentar la subida" onPress={() => send(lastUri.current!, secs)} /> : null}
          <Button label="Volver" variant="secondary" onPress={() => router.back()} />
        </View>
      ) : null}
    </View>
  );
}
