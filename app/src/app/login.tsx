// S18 Connect to your server and sign in. Closed accounts: e-mail + password, then the code of the authenticator app (mandatory).
// First sign-in: the authenticator is set up here. Sign-up only works for the addresses the server allows; the e-mail link activates it.
import { useState } from "react";
import { Linking, ScrollView, Text } from "react-native";
import { checkServer, enable2fa, forgotPassword, loginCode, loginStart, normalizeUrl, registerAccount, resendVerification, setup2fa, useSession } from "../data/client";
import { color, space, type } from "../theme";
import { Button, screenStyle } from "../ui";
import { ErrorBanner, Field } from "../ui/extras";

type Mode = "login" | "register" | "forgot" | "code" | "setup";

export default function Login() {
  const { lastUrl } = useSession();
  const [url, setUrl] = useState(lastUrl || process.env.EXPO_PUBLIC_DEFAULT_SERVER || "");
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState("");
  const [secret, setSecret] = useState<{ secret: string; otpauth: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);

  const go = (m: Mode) => { setMode(m); setError(null); setInfo(null); setCode(""); setUnverified(false); };
  const run = async (fn: () => Promise<void>) => {
    setError(null); setInfo(null); setBusy(true);
    try { await checkServer(url); await fn(); }
    catch (e) { const msg = e instanceof Error ? e.message : "No se pudo conectar."; setError(msg); setUnverified(/no verificada/i.test(msg)); }
    finally { setBusy(false); }
  };

  const submit = () => run(async () => {
    if (mode === "login") {
      const r = await loginStart(url, email, password);
      setTicket(r.ticket);
      if (r.requires2faSetup) { setSecret(await setup2fa(url, r.ticket)); setMode("setup"); } else setMode("code");
      setCode("");
    } else if (mode === "register") {
      const r = await registerAccount(url, email, password);
      go("login"); setInfo(r.message + " Después entra con tu correo y tu contraseña.");
    } else if (mode === "forgot") {
      const r = await forgotPassword(url, email);
      go("login"); setInfo(r.message);
    } else if (mode === "code") {
      await loginCode(url, ticket, code);
    } else {
      await enable2fa(url, ticket, code);
    }
  });

  const urlOk = normalizeUrl(url).length > 8;
  const ready = urlOk && (mode === "code" || mode === "setup" ? code.trim().length >= 6 : mode === "forgot" ? email.includes("@") : email.includes("@") && password.length > 0);
  const title = { login: "Entrar", register: "Crear cuenta", forgot: "Recuperar contraseña", code: "Código del autenticador", setup: "Activa el autenticador" }[mode];
  const action = { login: "Entrar", register: "Crear cuenta", forgot: "Enviar enlace", code: "Verificar y entrar", setup: "Confirmar y entrar" }[mode];

  return (
    <ScrollView style={screenStyle.page} contentContainerStyle={[screenStyle.content, { gap: space[4] }]} keyboardShouldPersistTaps="handled">
      <Text style={screenStyle.h1}>{mode === "login" ? "Tu servidor" : title}</Text>
      {mode === "login" ? <Text style={screenStyle.muted}>Escribe la dirección donde instalaste AiNotas y entra con tu cuenta. Solo pueden crear cuenta los correos que el propietario ha autorizado.</Text> : null}
      <ErrorBanner message={error} />
      {info ? <Text style={[type.sm, { color: color.success }]}>{info}</Text> : null}

      {mode === "login" || mode === "register" || mode === "forgot" ? (
        <>
          <Field label="Dirección del servidor" value={url} onChangeText={setUrl} placeholder="https://ainotas.ejemplo.com" keyboardType="url" textContentType="URL" />
          <Field label="Correo" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
          {mode !== "forgot" ? (
            <Field label={mode === "register" ? "Contraseña (mínimo 10 caracteres)" : "Contraseña"} value={password} onChangeText={setPassword} secureTextEntry
              autoComplete={mode === "register" ? "new-password" : "password"} textContentType={mode === "register" ? "newPassword" : "password"} onSubmitEditing={submit} />
          ) : <Text style={screenStyle.muted}>Te enviaremos un enlace (válido 1 hora) para elegir otra contraseña.</Text>}
        </>
      ) : null}

      {mode === "setup" && secret ? (
        <>
          <Text style={screenStyle.body}>Para proteger tus grabaciones hace falta una app autenticadora (Google Authenticator, Authy, 1Password…). Añade esta cuenta con la clave de abajo, o pulsa el botón si tu app se abre sola, y escribe el código de 6 dígitos que muestre.</Text>
          <Field label="Clave para la app autenticadora" value={secret.secret} editable={false} selectTextOnFocus />
          <Button label="Abrir en mi app autenticadora" variant="secondary" onPress={() => { void Linking.openURL(secret.otpauth).catch(() => setError("No se pudo abrir la app. Escribe la clave a mano.")); }} />
        </>
      ) : null}
      {mode === "code" || mode === "setup" ? (
        <Field label="Código de 6 dígitos" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={8} onSubmitEditing={submit} />
      ) : null}

      <Button label={action} onPress={submit} loading={busy} disabled={!ready} />

      {unverified ? <Button label="Reenviar el correo de verificación" variant="secondary" onPress={() => run(async () => { const r = await resendVerification(url, email); setInfo(r.message); setError(null); setUnverified(false); })} /> : null}
      {mode === "login" ? (
        <>
          <Button label="Crear cuenta" variant="secondary" onPress={() => go("register")} />
          <Button label="He olvidado mi contraseña" variant="secondary" onPress={() => go("forgot")} />
        </>
      ) : <Button label="Volver" variant="secondary" onPress={() => go("login")} />}
    </ScrollView>
  );
}
