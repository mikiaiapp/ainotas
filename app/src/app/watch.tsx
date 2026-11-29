// S16 Apple Watch remote: PREVIEW of the watch screen driven by the same state the phone uses.
// The real one is a SwiftUI watchOS target (WatchConnectivity); this lets us design and test the states.
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import { setWatchState, useWatchState } from "../data/api";
import { space, type } from "../theme";
import { Button, RecordButton, screenStyle } from "../ui";

export default function WatchPreview() {
  const router = useRouter();
  const w = useWatchState();
  return (
    <View style={[screenStyle.page, { alignItems: "center", justifyContent: "center", gap: space[4], padding: space[5] }]}>
      <View style={{ width: 200, minHeight: 240, borderRadius: 40, backgroundColor: "#000", alignItems: "center", justifyContent: "center", gap: space[3], padding: space[4] }}>
        <Text style={[type.xs, { color: "#ffffff" }]}>{w === "idle" ? "Listo" : w === "paused" ? "En pausa" : "Grabando"}</Text>
        <RecordButton state={w} onPress={() => { if (w === "idle") { setWatchState("recording"); router.push("/record"); } else { setWatchState("idle"); router.replace("/"); } }} />
        {w !== "idle" && <Button label={w === "paused" ? "Seguir" : "Pausa"} variant="secondary" onPress={() => setWatchState(w === "paused" ? "recording" : "paused")} />}
      </View>
      <Text style={[screenStyle.muted, { textAlign: "center", maxWidth: 320 }]}>
        Vista previa. Si el iPhone no está alcanzable, el reloj mostrará: "Abre la app en el iPhone".
      </Text>
    </View>
  );
}
