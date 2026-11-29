// S18 Connect to your server. TEMPORARY: name + password. The final user system replaces this screen's sign-in step.
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { checkServer, login, normalizeUrl, setupAdmin, useSession } from "../data/client";
import { space } from "../theme";
import { Button, screenStyle } from "../ui";
import { ErrorBanner, Field } from "../ui/extras";

export default function Login() {
  const { lastUrl } = useSession();
  const [url, setUrl] = useState(lastUrl || process.env.EXPO_PUBLIC_DEFAULT_SERVER || "");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null); setBusy(true);
    try {
      const status = await checkServer(url);
      setNeedsSetup(status.needsSetup);
      if (status.needsSetup) {
        if (!code.trim()) { setError("Este servidor es nuevo. Escribe el código de configuración que aparece en su registro."); return; }
        if (password.length < 10) { setError("La contraseña debe tener al menos 10 caracteres."); return; }
        await setupAdmin(url, name.trim(), password, code.trim());
      } else {
        await login(url, name.trim(), password);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo conectar."); }
    finally { setBusy(false); }
  };

  const ready = normalizeUrl(url).length > 8 && name.trim().length > 1 && password.length > 0;
  return (
    <ScrollView style={screenStyle.page} contentContainerStyle={[screenStyle.content, { gap: space[4] }]} keyboardShouldPersistTaps="handled">
      <Text style={screenStyle.h1}>Tu servidor</Text>
      <Text style={screenStyle.muted}>Escribe la dirección donde instalaste AiNotas (por ejemplo la de tu NAS por Tailscale o tu dominio).</Text>
      <ErrorBanner message={error} />
      <Field label="Dirección del servidor" value={url} onChangeText={setUrl} placeholder="https://ainotas.ejemplo.com" keyboardType="url" textContentType="URL" />
      <Field label="Nombre" value={name} onChangeText={setName} autoComplete="username" textContentType="username" />
      <Field label="Contraseña" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" onSubmitEditing={submit} />
      {needsSetup ? (
        <>
          <Text style={screenStyle.body}>Primer arranque: vas a crear la cuenta de administrador con este nombre y contraseña.</Text>
          <Field label="Código de configuración" value={code} onChangeText={setCode} />
        </>
      ) : null}
      <Button label={needsSetup ? "Crear administrador y entrar" : "Entrar"} onPress={submit} loading={busy} disabled={!ready} />
      <Text style={screenStyle.muted}>Acceso temporal: más adelante este paso se sustituye por el sistema de usuarios definitivo.</Text>
    </ScrollView>
  );
}
