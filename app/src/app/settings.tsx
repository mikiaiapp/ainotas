// S14 Settings: my provider choice (with price / free limits), keys for the owner, password, sign out.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { changePassword, saveSettings, useSettings } from "../data/api";
import { logout, useSession } from "../data/client";
import type { ProviderGroup, ProviderInfo } from "../data/types";
import { color, radius, space, type } from "../theme";
import { Button, Chip, Skeleton, screenStyle } from "../ui";
import { ErrorBanner, Field, TierBadge } from "../ui/extras";

type Kind = "stt" | "llm";

function ProviderCard({ kind, p, selected, isDefault, isAdmin, onSaved, onError }: {
  kind: Kind; p: ProviderInfo; selected: boolean; isDefault: boolean; isAdmin: boolean; onSaved: () => void; onError: (m: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(p.baseUrl ?? "");
  const [model, setModel] = useState(p.model ?? "");
  const run = async (patch: Parameters<typeof saveSettings>[0]) => { onError(null); try { await saveSettings(patch); onSaved(); } catch (e) { onError(e instanceof Error ? e.message : "No se pudo guardar."); } };
  const pick = () => run(kind === "stt" ? { stt_provider: p.id } : { llm_provider: p.id });

  return (
    <View style={[screenStyle.card, selected && { borderColor: color.accent, borderWidth: 2 }]}>
      <Pressable accessibilityRole="radio" accessibilityState={{ selected, disabled: !p.configured }} disabled={!p.configured} onPress={pick} style={{ gap: space[1], minHeight: 44 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space[2], flexWrap: "wrap" }}>
          <Text style={[type.base, { color: color.text, fontWeight: "700" }]}>{selected ? "● " : "○ "}{p.name}</Text>
          <TierBadge tier={p.pricing.tier} />
          {kind === "stt" ? (p.diarization ? <Chip text="Separa hablantes" tone="neutral" /> : <Chip text="No separa hablantes" tone="warning" />) : null}
          {isDefault ? <Chip text="Predeterminado" tone="neutral" /> : null}
          {!p.configured ? <Chip text="Sin configurar" tone="danger" /> : null}
        </View>
      </Pressable>
      <Text style={screenStyle.body}>{p.pricing.summary}</Text>
      {p.pricing.unconfirmed ? <Text style={[type.sm, { color: color.warning }]}>Sin confirmar: {p.pricing.unconfirmed}</Text> : null}
      <Text style={screenStyle.muted}>{p.notes}</Text>
      <Text style={[type.xs, { color: color.muted }]}>Comprobado el {p.pricing.checked}. Los precios cambian: confírmalo en la web del proveedor.</Text>
      {p.pricing.url ? <Text accessibilityRole="link" onPress={() => void Linking.openURL(p.pricing.url)} style={[type.sm, { color: color.accent }]}>Ver precios oficiales</Text> : null}

      {isAdmin ? (
        <View style={{ gap: space[2], borderTopWidth: 1, borderTopColor: color.border, paddingTop: space[2] }}>
          <Button label={open ? "Ocultar configuración" : "Configurar (propietario)"} variant="ghost" onPress={() => setOpen(!open)} />
          {open ? (
            <>
              {p.needsKey ? <Field label={p.hasKey ? "Clave API (ya guardada; escribe otra para cambiarla)" : "Clave API"} value={key} onChangeText={setKey} secureTextEntry placeholder={p.hasKey ? "••••••••" : ""} /> : null}
              {p.needsBaseUrl ? <Field label="Dirección base (hasta /v1)" value={baseUrl} onChangeText={setBaseUrl} keyboardType="url" /> : null}
              <Field label={`Modelo (vacío = ${p.defaultModel})`} value={model} onChangeText={setModel} />
              <Button label="Guardar" onPress={() => run({ [kind]: { [p.id]: { ...(key ? { apiKey: key } : {}), ...(p.needsBaseUrl ? { baseUrl } : {}), model } } }).then(() => setKey(""))} />
              {p.hasKey ? <Button label="Quitar la clave" variant="ghost" onPress={() => run({ [kind]: { [p.id]: { apiKey: null } } })} /> : null}
              <Button label="Usar como predeterminado de la casa" variant="secondary" disabled={!p.configured} onPress={() => run(kind === "stt" ? { default_stt_provider: p.id } : { default_llm_provider: p.id })} />
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Group({ kind, title, group, isAdmin, onSaved, onError }: { kind: Kind; title: string; group: ProviderGroup; isAdmin: boolean; onSaved: () => void; onError: (m: string | null) => void }) {
  return (
    <View style={{ gap: space[3] }}>
      <Text style={screenStyle.h2}>{title}</Text>
      {group.providers.map((p) => <ProviderCard key={p.id} kind={kind} p={p} selected={group.selected === p.id} isDefault={group.household_default === p.id} isAdmin={isAdmin} onSaved={onSaved} onError={onError} />)}
    </View>
  );
}

export default function Settings() {
  const router = useRouter();
  const { session } = useSession();
  const { data, error, reload } = useSettings();
  const [actionError, setActionError] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const isAdmin = session?.user.role === "admin";

  return (
    <ScrollView style={screenStyle.page} contentContainerStyle={[screenStyle.content, { gap: space[5], paddingBottom: space[8] }]}>
      <View style={{ gap: space[1] }}>
        <Text style={screenStyle.h2}>Sesión</Text>
        <Text style={screenStyle.body}>{session?.user.email}{isAdmin ? " (propietario)" : ""}</Text>
        <Text style={screenStyle.muted}>{session?.url}</Text>
      </View>
      <ErrorBanner message={actionError ?? error} onRetry={error ? reload : undefined} />
      {!data && !error ? <Skeleton lines={4} /> : null}
      {data ? <Group kind="stt" title="Transcripción (voz a texto)" group={data.stt} isAdmin={isAdmin} onSaved={reload} onError={setActionError} /> : null}
      {data ? <Group kind="llm" title="Modelo de texto (resumen, mapa, tareas y chat)" group={data.llm} isAdmin={isAdmin} onSaved={reload} onError={setActionError} /> : null}
      {!isAdmin ? <Text style={screenStyle.muted}>Las claves de los proveedores las introduce el propietario de la cuenta. Tú eliges cuál usar entre los configurados.</Text> : null}

      <View style={{ gap: space[2] }}>
        <Text style={screenStyle.h2}>Cuenta</Text>
        {!pwOpen ? <Button label="Cambiar contraseña" variant="secondary" onPress={() => setPwOpen(true)} /> : (
          <View style={{ gap: space[2] }}>
            <Field label="Contraseña actual" value={current} onChangeText={setCurrent} secureTextEntry />
            <Field label="Contraseña nueva (mínimo 10 caracteres)" value={next} onChangeText={setNext} secureTextEntry />
            {pwMsg ? <Text style={[type.sm, { color: pwMsg.startsWith("Listo") ? color.success : color.danger }]}>{pwMsg}</Text> : null}
            <Button label="Guardar contraseña" onPress={async () => { try { await changePassword(current, next); setPwMsg("Listo: contraseña cambiada. Se cerró la sesión en tus otros dispositivos."); setCurrent(""); setNext(""); } catch (e) { setPwMsg(e instanceof Error ? e.message : "No se pudo cambiar."); } }} disabled={next.length < 10 || !current} />
          </View>
        )}
        <Button label="Cerrar sesión" variant="danger" onPress={async () => { await logout(); router.replace("/login"); }} />
        <Button label="Cerrar sesión en todos mis dispositivos" variant="secondary" onPress={async () => { await logout(true); router.replace("/login"); }} />
      </View>
      <View style={{ height: radius.lg }} />
    </ScrollView>
  );
}
