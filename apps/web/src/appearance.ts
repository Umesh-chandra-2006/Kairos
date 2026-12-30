import { useSyncExternalStore } from "react";

export type Appearance = "system" | "light" | "dark";
const KEY = "kairos.appearance";
const listeners = new Set<() => void>();

function read(): Appearance {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

let current = read();

/** The colours are in styles.css: data-theme wins over the device's own setting. */
export function applyAppearance(): void {
  if (current === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = current;
}

export function setAppearance(next: Appearance): void {
  current = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
  applyAppearance();
  listeners.forEach((l) => l());
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
