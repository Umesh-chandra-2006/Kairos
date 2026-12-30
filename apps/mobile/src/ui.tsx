import { useEffect, useRef, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextProps,
  type ViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { BAND_LABELS, type Band } from "@kairos/shared";
import { fonts, useTheme } from "./theme";

export { fonts, useAppearance, useTheme, type Appearance } from "./theme";

const tabScrolls = new Set<() => void>();
/** The tour lights up the top part of each tab. */
export function scrollTabsToTop(): void {
  tabScrolls.forEach((scroll) => scroll());
}

/** `tab`: the screen sits above the tab bar, which already leaves room for the phone's own buttons. */
export function Screen({ children, scroll = true, tab = false }: { children: ReactNode; scroll?: boolean; tab?: boolean }) {
  const t = useTheme();
  const list = useRef<ScrollView>(null);
  useEffect(() => {
    if (!tab) return;
    const toTop = () => list.current?.scrollTo({ y: 0, animated: false });
    tabScrolls.add(toTop);
    return () => {
      tabScrolls.delete(toTop);
    };
  }, [tab]);
  return (
    <SafeAreaView edges={tab ? ["top", "left", "right"] : undefined} style={[styles.flex, { backgroundColor: t.bg }]}>
      {scroll ? (
        <ScrollView ref={list} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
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

export function T({ variant = "body", strong, style, ...props }: TextProps & { variant?: Variant; strong?: boolean }) {
  const t = useTheme();
  const color =
    variant === "muted" || variant === "hint" ? t.muted : variant === "eyebrow" ? t.primary : variant === "error" ? t.danger : t.text;
  return <Text {...props} style={[styles[variant], strong && { fontFamily: fonts.bodySemi }, { color }, style]} />;
}

/** The signature of the design: one ring, "a moment being measured". `progress` is 0 to 1. */
export function MomentRing({ progress, size = 170, children }: { progress: number; size?: number; children?: ReactNode }) {
  const t = useTheme();
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const around = 2 * Math.PI * radius;
  const ring = { cx: size / 2, cy: size / 2, r: radius, fill: "none", strokeWidth: stroke };
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", alignSelf: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle {...ring} stroke={t.surface2} />
        <Circle
          {...ring}
          stroke={t.primary}
          strokeLinecap="round"
          strokeDasharray={around}
          strokeDashoffset={around * (1 - Math.max(0, Math.min(1, progress)))}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={{ alignItems: "center", paddingHorizontal: 24 }}>{children}</View>
    </View>
  );
}

/** One number with its name, in a box of its own. */
export function Stat({ value, label, gold }: { value: number | string; label: string; gold?: boolean }) {
  const t = useTheme();
  return (
    <Card style={{ flex: 1, alignItems: "center", padding: 12, gap: 0 }}>
      <T variant="heading" style={{ fontFamily: fonts.label, color: gold ? t.primary : t.text }}>{value}</T>
      <T variant="hint" style={{ fontFamily: fonts.label, fontSize: 9, letterSpacing: 0.8, textTransform: "uppercase" }}>{label}</T>
    </Card>
  );
}

/** Marks a row that opens another screen. */
export function Chevron() {
  const t = useTheme();
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path d="M9 6l6 6-6 6" stroke={t.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** The Kairos mark with the name, on the sign-in screen (docs/brand/kairos-symbol.svg). */
export function Logo() {
  const bars = [[0, 0, 276], [69, 82, 112], [138, 39, 90], [138, 147, 90], [207, 3, 78], [207, 195, 78]] as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Svg width={36} height={36} viewBox="0 0 1024 1024">
        <Defs>
          <LinearGradient id="gold" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={276}>
            <Stop offset={0} stopColor="#FFC720" />
            <Stop offset={1} stopColor="#E88A00" />
          </LinearGradient>
        </Defs>
        <G transform="translate(217.56 194.56) scale(2.3003)" fill="url(#gold)">
          {bars.map(([x, y, height]) => (
            <Rect key={`${x}-${y}`} x={x} y={y} width={49} height={height} rx={24.5} />
          ))}
        </G>
      </Svg>
      <T style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 30 }}>Kairos</T>
    </View>
  );
}

export function LockIcon({ size = 14 }: { size?: number }) {
  const t = useTheme();
  const line = { stroke: t.muted, strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={5} y={11} width={14} height={9} rx={2} {...line} />
      <Path d="M8 11V8a4 4 0 0 1 8 0v3" {...line} />
    </Svg>
  );
}

/** A short message over the page that goes away by itself. */
export function Toast({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  const t = useTheme();
  useEffect(() => {
    const timer = setTimeout(onClose, 6_000);
    return () => clearTimeout(timer);
  }, [title, onClose]);
  return (
    <Pressable
      accessibilityLiveRegion="polite"
      onPress={onClose}
      style={{ position: "absolute", left: 16, right: 16, bottom: 14, gap: 3, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: t.primary, backgroundColor: t.surface2, elevation: 6 }}
    >
      <T strong>{title}</T>
      <T variant="hint">{text}</T>
    </Pressable>
  );
}

/** A small fact (the streak, a timer). Not a button. */
export function Pill({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: t.surface2, borderColor: t.line }]}>
      <Text style={{ fontFamily: fonts.label, fontSize: 12, color: t.muted }}>{children}</Text>
    </View>
  );
}

/** A gold outlined label, such as the unit's skill. Not a button. */
export function Tag({ label }: { label: string }) {
  const t = useTheme();
  return (
    <View style={[styles.tag, { borderColor: `${t.primary}55`, backgroundColor: `${t.primary}18` }]}>
      <Text style={{ fontFamily: fonts.label, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase", color: t.primary }}>{label}</Text>
    </View>
  );
}

const BAND_FILL: Record<Band, `${number}%`> = { needs_work: "33%", solid: "67%", strong: "100%" };

/** One line of the result: what was graded, its band in words, and a bar in thirds. */
export function BandBar({ label, band, missing = "on its way" }: { label: string; band: Band | null; missing?: string }) {
  const t = useTheme();
  const color = band ? t.bands[band].fg : t.muted;
  return (
    <View style={{ gap: 7 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <T strong>{label}</T>
        <Text style={{ fontFamily: fonts.label, fontSize: 13, lineHeight: 22, color }}>{band ? BAND_LABELS[band] : missing}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 4, backgroundColor: t.surface2 }}>
        {band && <View style={{ height: 6, borderRadius: 4, width: BAND_FILL[band], backgroundColor: color }} />}
      </View>
    </View>
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  kind?: "primary" | "default" | "danger" | "link";
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  small?: boolean;
  /** A link that lines up with the text above it instead of standing in the middle. */
  left?: boolean;
}

export function Button({ label, onPress, kind = "default", disabled, busy, selected, small, left }: ButtonProps) {
  const t = useTheme();
  if (kind === "link") {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} hitSlop={8} style={[styles.linkButton, left && { alignSelf: "flex-start" }]}>
        <Text style={[styles.body, { color: t.primary, fontFamily: fonts.bodySemi, fontSize: 14 }]}>{label}</Text>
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
          backgroundColor: primary ? t.primary : "transparent",
          borderColor: primary || selected ? t.primary : kind === "danger" ? t.danger : t.line,
          borderWidth: selected ? 2 : 1,
          opacity: disabled || busy ? 0.55 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonLabel, primary && { fontFamily: fonts.bodyBold }, small && styles.buttonLabelSmall, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: t.primary }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.muted}
        {...props}
        style={[styles.input, props.multiline && styles.inputMultiline, { color: t.text, backgroundColor: t.surface, borderColor: t.line }]}
      />
      {hint ? <T variant="hint">{hint}</T> : null}
    </View>
  );
}

/**
 * A band is always shown as its label. There is no numeric score anywhere.
 * `null`: no band, or not yet; `missing` says which.
 */
export function BandChip({ label, band, missing = "on its way" }: { label: string; band: Band | null; missing?: string }) {
  const t = useTheme();
  const colors = band ? t.bands[band] : { fg: t.muted, bg: "transparent" };
  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: colors.bg },
        !band && { borderWidth: 1, borderStyle: "dashed", borderColor: t.line },
      ]}
    >
      <Text style={[styles.chipText, { color: colors.fg }]}>
        {label}: {band ? BAND_LABELS[band] : missing}
      </Text>
    </View>
  );
}

export function Row({ style, ...props }: ViewProps) {
  return <View {...props} style={[styles.row, style]} />;
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { padding: 20, paddingBottom: 48, gap: 16 },
  card: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  center: { alignItems: "center" },
  title: { fontFamily: fonts.display, fontSize: 27, lineHeight: 34, letterSpacing: -0.3 },
  heading: { fontFamily: fonts.displaySemi, fontSize: 19, lineHeight: 26 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  muted: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  hint: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  eyebrow: { fontFamily: fonts.label, fontSize: 10.5, lineHeight: 16, letterSpacing: 1.5, textTransform: "uppercase" },
  error: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  prompt: { fontFamily: fonts.displaySemi, fontSize: 20, lineHeight: 27 },
  timer: { fontVariant: ["tabular-nums"], fontFamily: fonts.label, fontSize: 40, lineHeight: 50, textAlign: "center" },
  label: { fontFamily: fonts.label, fontSize: 10.5, letterSpacing: 1.5, textTransform: "uppercase" },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5, alignSelf: "flex-start" },
  tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  button: { minHeight: 50, borderRadius: 7, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  buttonSmall: { minHeight: 40, paddingVertical: 6, alignSelf: "flex-start" },
  buttonLabel: { fontFamily: fonts.bodySemi, fontSize: 15 },
  buttonLabelSmall: { fontSize: 14 },
  linkButton: { paddingVertical: 8, alignSelf: "center" },
  field: { gap: 6 },
  input: { fontFamily: fonts.body, borderWidth: 1, borderRadius: 7, paddingHorizontal: 14, minHeight: 50, fontSize: 15 },
  inputMultiline: { minHeight: 84, paddingVertical: 12, lineHeight: 21, textAlignVertical: "top" },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontFamily: fonts.label, fontSize: 11 },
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
