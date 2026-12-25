import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
  type TextInputProps,
  type TextProps,
  type ViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BAND_LABELS, type Band } from "@kairos/shared";

const light = {
  bg: "#f6f7f9",
  surface: "#ffffff",
  text: "#0f172a",
  muted: "#5b6577",
  line: "#e2e6ec",
  primary: "#1d4ed8",
  primaryText: "#ffffff",
  danger: "#b91c1c",
  bands: {
    needs_work: { fg: "#9a3412", bg: "#ffedd5" },
    solid: { fg: "#1e40af", bg: "#dbeafe" },
    strong: { fg: "#166534", bg: "#dcfce7" },
  },
};
const dark: typeof light = {
  bg: "#0b1220",
  surface: "#131c2e",
  text: "#e8edf5",
  muted: "#9aa6ba",
  line: "#25314a",
  primary: "#60a5fa",
  primaryText: "#0b1220",
  danger: "#f87171",
  bands: {
    needs_work: { fg: "#fdba74", bg: "#43210f" },
    solid: { fg: "#93c5fd", bg: "#172a4d" },
    strong: { fg: "#86efac", bg: "#123322" },
  },
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
}

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const t = useTheme();
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: t.bg }]}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.page, styles.flex]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ style, ...props }: ViewProps) {
  const t = useTheme();
  return <View {...props} style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }, style]} />;
}

type Variant = "title" | "heading" | "body" | "muted" | "hint" | "eyebrow" | "error" | "prompt" | "timer";

export function T({ variant = "body", style, ...props }: TextProps & { variant?: Variant }) {
  const t = useTheme();
  const color = variant === "muted" || variant === "hint" || variant === "eyebrow" ? t.muted : variant === "error" ? t.danger : t.text;
  return <Text {...props} style={[styles[variant], { color }, style]} />;
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  kind?: "primary" | "default" | "danger" | "link";
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  small?: boolean;
}

export function Button({ label, onPress, kind = "default", disabled, busy, selected, small }: ButtonProps) {
  const t = useTheme();
  if (kind === "link") {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} hitSlop={8} style={styles.linkButton}>
        <Text style={[styles.body, { color: t.primary, textDecorationLine: "underline" }]}>{label}</Text>
      </Pressable>
    );
  }
  const primary = kind === "primary";
  const fg = primary ? t.primaryText : kind === "danger" ? t.danger : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || busy), selected }}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        {
          backgroundColor: primary ? t.primary : t.surface,
          borderColor: primary || selected ? t.primary : kind === "danger" ? t.danger : t.line,
          borderWidth: selected ? 2 : 1,
          opacity: disabled || busy ? 0.55 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonLabel, small && styles.buttonLabelSmall, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <T>{label}</T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.muted}
        {...props}
        style={[styles.input, { color: t.text, backgroundColor: t.bg, borderColor: t.line }]}
      />
      {hint ? <T variant="hint">{hint}</T> : null}
    </View>
  );
}

/**
 * A band is always shown as its label. There is no numeric score anywhere.
 * `null`: a held grade whose content or structure feedback is still on its way.
 */
export function BandChip({ label, band, large }: { label: string; band: Band | null; large?: boolean }) {
  const t = useTheme();
  const colors = band ? t.bands[band] : { fg: t.muted, bg: "transparent" };
  return (
    <View
      style={[
        styles.chip,
        large && styles.chipLarge,
        { backgroundColor: colors.bg },
        !band && { borderWidth: 1, borderStyle: "dashed", borderColor: t.line },
      ]}
    >
      <Text style={[large ? styles.chipTextLarge : styles.chipText, { color: colors.fg }]}>
        {label}: {band ? BAND_LABELS[band] : "on its way"}
      </Text>
    </View>
  );
}

export function Row({ style, ...props }: ViewProps) {
  return <View {...props} style={[styles.row, style]} />;
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { padding: 16, paddingBottom: 48, gap: 16 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  center: { alignItems: "center" },
  title: { fontSize: 26, fontWeight: "700" },
  heading: { fontSize: 18, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 23 },
  muted: { fontSize: 16, lineHeight: 23 },
  hint: { fontSize: 14, lineHeight: 20 },
  eyebrow: { fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase" },
  error: { fontSize: 16, lineHeight: 23 },
  prompt: { fontSize: 19, fontWeight: "600", lineHeight: 26 },
  timer: { fontSize: 52, fontWeight: "700", fontVariant: ["tabular-nums"], textAlign: "center" },
  button: { minHeight: 48, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  buttonSmall: { minHeight: 40, paddingVertical: 6, alignSelf: "flex-start" },
  buttonLabel: { fontSize: 16, fontWeight: "600" },
  buttonLabelSmall: { fontSize: 14 },
  linkButton: { paddingVertical: 8, alignSelf: "center" },
  field: { gap: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 16 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  chipLarge: { paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: "600" },
  chipTextLarge: { fontSize: 15, fontWeight: "600" },
});

/** A checkbox with its label; the whole row can be tapped. */
export function Check({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", minHeight: 44 }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: checked ? t.primary : t.muted,
          backgroundColor: checked ? t.primary : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked && <T style={{ color: t.primaryText, fontSize: 15, lineHeight: 18 }}>✓</T>}
      </View>
      <T style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}
