import React from "react";
import { Text, TextInput, View, type TextInputProps } from "react-native";
import type { Tier } from "../data/types";
import { color, layout, radius, space, type } from "../theme";
import { Chip } from "./index";

export function ErrorBanner({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: "#fdecec", borderRadius: radius.md, padding: space[3], gap: space[2], borderWidth: 1, borderColor: color.danger }}>
      <Text style={[type.sm, { color: color.danger }]}>{message}</Text>
      {onRetry ? <Text accessibilityRole="button" onPress={onRetry} style={[type.sm, { color: color.accent, fontWeight: "600" }]}>Reintentar</Text> : null}
    </View>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space[1] }}>
      <Text style={[type.sm, { color: color.muted }]}>{label}</Text>
      <TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} placeholderTextColor={color.muted} {...props}
        style={{ ...type.base, color: color.text, borderWidth: 1, borderColor: color.borderInput, borderRadius: radius.md, minHeight: layout.touchMin, paddingHorizontal: space[3] }} />
    </View>
  );
}

const TIER: Record<Tier, { text: string; tone: "success" | "warning" | "neutral" }> = {
  free: { text: "Gratis", tone: "success" },
  free_credit: { text: "Crédito gratuito", tone: "success" },
  free_limited: { text: "Límites gratuitos", tone: "warning" },
  paid: { text: "De pago", tone: "neutral" },
};
export const TierBadge = ({ tier }: { tier: Tier }) => <Chip text={TIER[tier].text} tone={TIER[tier].tone} />;
