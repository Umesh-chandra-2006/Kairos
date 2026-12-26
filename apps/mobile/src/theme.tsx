import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import * as SecureStore from "expo-secure-store";
import type { Band } from "@kairos/shared";

/**
 * The Kairos design: near-black (or cream paper) with one gold accent and serif titles.
 * Colours and type come from the first Kairos phone app.
 */
export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  muted: string;
  line: string;
  primary: string;
  primaryText: string;
  danger: string;
  success: string;
  bands: Record<Band, { fg: string; bg: string }>;
}

function palette(c: Omit<Theme, "bands">): Theme {
  const band = (fg: string) => ({ fg, bg: `${fg}1F` });
  return { ...c, bands: { needs_work: band(c.danger), solid: band(c.primary), strong: band(c.success) } };
}

const darkTheme = palette({
  dark: true,
  bg: "#0A0A0A",
  surface: "#121212",
  surface2: "#1F1B12",
  text: "#F5F1E6",
  muted: "#8A8378",
  line: "#1F1B12",
  primary: "#E3B341",
  primaryText: "#241C08",
  danger: "#E0524A",
  success: "#4CAF6D",
});

const lightTheme = palette({
  dark: false,
  bg: "#F7F4EC",
  surface: "#FBF8F0",
  surface2: "#F1EDE0",
  text: "#1C1811",
  muted: "#6B6355",
  line: "#E4DDC9",
  primary: "#8A6415",
  primaryText: "#FBF4E1",
  danger: "#C0433B",
  success: "#2F7547",
});

/** One typeface for everything, numbers included. Loaded in app/_layout.tsx. Android needs the exact family for each weight, so never set fontWeight. */
export const fonts = {
  display: "Inter_700Bold",
  displaySemi: "Inter_600SemiBold",
  body: "Inter_400Regular",
  bodySemi: "Inter_600SemiBold",
  bodyBold: "Inter_700Bold",
  /** Small labels and numbers. */
  label: "Inter_600SemiBold",
};

export type Appearance = "system" | "light" | "dark";
const KEY = "kairos.appearance";

const ThemeContext = createContext<{ theme: Theme; appearance: Appearance; setAppearance: (next: Appearance) => void } | null>(null);

/** Follows the phone's light or dark setting unless the user picked one in Settings. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const phone = useColorScheme();
  const [appearance, setState] = useState<Appearance | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(KEY).then(
      (saved) => setState(saved === "light" || saved === "dark" ? saved : "system"),
      () => setState("system"),
    );
  }, []);

  const setAppearance = useCallback((next: Appearance) => {
    setState(next);
    void SecureStore.setItemAsync(KEY, next).catch(() => undefined);
  }, []);

  const theme = (appearance === "system" ? phone !== "light" : appearance === "dark") ? darkTheme : lightTheme;
  const value = useMemo(() => ({ theme, appearance: appearance ?? "system", setAppearance }), [theme, appearance, setAppearance]);
  // Wait for the saved choice, so the app never opens in the wrong colours for a moment.
  if (appearance === null) return null;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppearance() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useAppearance needs ThemeProvider");
  return value;
}

export function useTheme(): Theme {
  return useAppearance().theme;
}
