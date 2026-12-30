import { useEffect, useRef, useState, type ReactNode } from "react";
import { BackHandler, StyleSheet, useWindowDimensions, View } from "react-native";
import { TOUR_STEPS, type TabName } from "@kairos/shared";
import { Button, scrollTabsToTop, T, useTheme } from "./ui";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const GAP = 12;
const targets = new Map<TabName, View>();

/** Marks the part of a tab that the tour lights up. */
export function TourTarget({ tab, children }: { tab: TabName; children: ReactNode }) {
  const ref = useRef<View>(null);
  useEffect(() => {
    const view = ref.current;
    if (view) targets.set(tab, view);
    return () => {
      if (targets.get(tab) === view) targets.delete(tab);
    };
  }, [tab]);
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  );
}

const measure = (view: View) => new Promise<Box>((done) => view.measureInWindow((x, y, width, height) => done({ x, y, width, height })));

/** A short walk through the five tabs. Can be left at any step; the phone's back button leaves it too. */
export function Tour({ bottom, onTab, onClose }: { bottom: number; onTab: (tab: TabName) => void; onClose: () => void }) {
  const t = useTheme();
  const screen = useWindowDimensions();
  const [at, setAt] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardHeight, setCardHeight] = useState(0);
  const root = useRef<View>(null);
  const step = TOUR_STEPS[at]!;
  const last = at === TOUR_STEPS.length - 1;
  const calls = useRef({ onTab, onClose });
  calls.current = { onTab, onClose };

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      calls.current.onClose();
      return true;
    });
    return () => sub.remove();
  }, []);

  // Opens the tab, then follows its part on screen while the tab loads and settles.
  useEffect(() => {
    let live = true;
    let before = "";
    setBox(null);
    calls.current.onTab(step.tab);
    scrollTabsToTop();
    const look = async () => {
      const view = targets.get(step.tab);
      if (!view || !root.current) return;
      const [part, all] = await Promise.all([measure(view), measure(root.current)]);
      if (!live || part.width === 0) return;
      const y = Math.max(4, part.y - all.y - 6);
      const height = Math.min(all.height - bottom - 4, part.y - all.y + part.height + 6) - y;
      const next = height < 30 ? null : { x: Math.max(4, part.x - all.x - 6), y, width: Math.min(all.width - 8, part.width + 12), height };
      const key = JSON.stringify(next);
      if (key !== before) setBox(next);
      before = key;
    };
    void look();
    const timer = setInterval(() => void look(), 150);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [step.tab, bottom]);

  // Below the lit part where there is room, above it, or over the bottom of the screen.
  const under = box ? box.y + box.height + GAP : 0;
  const top = !box
    ? (screen.height - cardHeight) / 2
    : screen.height - under >= cardHeight + GAP * 2
      ? under
      : box.y >= cardHeight + GAP * 4
        ? box.y - cardHeight - GAP
        : screen.height - cardHeight - bottom - GAP;
  const shade = { position: "absolute" as const, backgroundColor: "#000000B3" };

  return (
    <View ref={root} collapsable={false} accessibilityViewIsModal style={StyleSheet.absoluteFill}>
      {box ? (
        <>
          <View style={[shade, { top: 0, left: 0, right: 0, height: box.y }]} />
          <View style={[shade, { top: box.y, left: 0, width: box.x, height: box.height }]} />
          <View style={[shade, { top: box.y, left: box.x + box.width, right: 0, height: box.height }]} />
          <View style={[shade, { top: box.y + box.height, left: 0, right: 0, bottom: 0 }]} />
          <View style={{ position: "absolute", left: box.x, top: box.y, width: box.width, height: box.height, borderWidth: 2, borderRadius: 14, borderColor: t.primary }} />
        </>
      ) : (
        <View style={[shade, StyleSheet.absoluteFill]} />
      )}
      {/* Covers the page, so nothing behind the tour can be pressed. */}
      <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} />
      <View
        accessibilityLiveRegion="polite"
        onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}
        style={{
          position: "absolute",
          top,
          left: GAP,
          right: GAP,
          maxWidth: 420,
          alignSelf: "center",
          gap: 10,
          padding: 16,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: t.primary,
          backgroundColor: t.surface,
          opacity: cardHeight ? 1 : 0,
        }}
      >
        <T variant="heading">{step.title}</T>
        <T variant="muted">{step.text}</T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <T variant="hint" style={{ flex: 1 }}>
            {at + 1} of {TOUR_STEPS.length}
          </T>
          {!last && <Button kind="link" label="Skip" onPress={onClose} />}
          {at > 0 && <Button small label="Back" onPress={() => setAt(at - 1)} />}
          <Button small kind="primary" label={last ? "Finish" : "Next"} onPress={() => (last ? onClose() : setAt(at + 1))} />
        </View>
      </View>
    </View>
  );
}
