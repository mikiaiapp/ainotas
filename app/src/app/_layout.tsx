import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { loadSession, useSession } from "../data/client";
import { color } from "../theme";

export default function Layout() {
  const { ready, session } = useSession();
  useEffect(() => { void loadSession(); }, []);
  if (!ready) return null;
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: color.bg }, headerTintColor: color.text, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Protected guard={!!session}>
          <Stack.Screen name="index" options={{ title: "AiNotas" }} />
          <Stack.Screen name="record" options={{ title: "Grabando", presentation: "modal", gestureEnabled: false }} />
          <Stack.Screen name="recording/[id]" options={{ title: "" }} />
          <Stack.Screen name="recording/compare/[id]" options={{ title: "Comparar transcripciones" }} />
          <Stack.Screen name="share/[id]" options={{ title: "Compartir", presentation: "modal" }} />
          <Stack.Screen name="settings" options={{ title: "Ajustes" }} />
          <Stack.Screen name="watch" options={{ title: "Mando del reloj (vista previa)" }} />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="login" options={{ title: "Conectar con tu servidor", headerShown: true }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
