import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, View } from "react-native";
import { useFocusEffect } from "expo-router";
import Constants from "expo-constants";
import { APP_DOWNLOAD_URL, isOlderVersion } from "@kairos/shared";
import { api } from "./api";
import { clearAppFiles, fetchAppFile, openInstaller } from "./appFile";
import { Button, Card, T, useTheme } from "./ui";

/** Closed by the user: stays away until the app is started again. */
let closed = false;

type State = { name: "idle" } | { name: "loading"; share: number } | { name: "ready"; uri: string } | { name: "failed" };

/**
 * "Update available", at the top of Today. Downloads only after a tap, checks the file against the
 * server's fingerprint and opens Android's install window. Silent when the server cannot be reached.
 */
export function UpdateCard() {
  const t = useTheme();
  const [newest, setNewest] = useState<{ version: string; sha256: string | null } | null>(null);
  const [hidden, setHidden] = useState(closed);
  const [state, setState] = useState<State>({ name: "idle" });
  const onToday = useRef(false);
  useFocusEffect(
    useCallback(() => {
      onToday.current = true;
      return () => {
        onToday.current = false;
      };
    }, []),
  );

  useEffect(() => {
    const look = () =>
      void api.config().then(
        (c) => {
          const version = isOlderVersion(Constants.expoConfig?.version, c.latestAppVersion) ? c.latestAppVersion : null;
          setNewest(version ? { version, sha256: c.latestAppSha256 ?? null } : null);
          void clearAppFiles(version);
        },
        () => undefined,
      );
    look();
    // The app can stay open for days.
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") look();
    });
    return () => sub.remove();
  }, []);

  if (hidden || !newest) return null;
  const { version, sha256 } = newest;
  const openLink = () => void Linking.openURL(APP_DOWNLOAD_URL).catch(() => undefined);

  async function install(uri: string) {
    try {
      await openInstaller(uri);
    } catch {
      setState({ name: "failed" });
    }
  }

  async function update() {
    if (!sha256 || Platform.OS !== "android") return openLink();
    setState({ name: "loading", share: 0 });
    try {
      const uri = await fetchAppFile({ version, sha256 }, (share) => setState({ name: "loading", share }));
      setState({ name: "ready", uri });
      // The install window never opens over a recording or another app: then the button waits here.
      if (onToday.current && AppState.currentState === "active") await install(uri);
    } catch {
      setState({ name: "failed" });
    }
  }

  return (
    <Card style={{ borderColor: t.primary }}>
      <T variant="eyebrow">Update available</T>
      {state.name === "idle" && (
        <>
          <T>Kairos {version} is ready. Your account and answers stay as they are.</T>
          <T variant="hint">Downloads about 30 MB, then Android asks you to install it.</T>
          <Button kind="primary" label="Update" onPress={() => void update()} />
        </>
      )}
      {state.name === "loading" && (
        <>
          <T>{state.share < 1 ? `Downloading Kairos ${version}: ${Math.floor(state.share * 100)}%` : "Checking the file…"}</T>
          <View accessibilityRole="progressbar" style={{ height: 6, borderRadius: 4, overflow: "hidden", backgroundColor: t.surface2 }}>
            <View style={{ height: 6, borderRadius: 4, width: `${state.share * 100}%`, backgroundColor: t.primary }} />
          </View>
          <T variant="hint">You can keep using Kairos.</T>
        </>
      )}
      {state.name === "ready" && (
        <>
          <T>Kairos {version} is downloaded.</T>
          <T variant="hint">If Android says this app may not install others, tap Settings, allow it for Kairos, come back and tap Install again.</T>
          <Button kind="primary" label="Install" onPress={() => void install(state.uri)} />
        </>
      )}
      {state.name === "failed" && (
        <>
          <T>The update did not work this time. Check your connection and try again, or download it in your browser.</T>
          <Button kind="primary" label="Try again" onPress={() => void update()} />
          <Button label="Download in the browser" onPress={openLink} />
        </>
      )}
      {state.name !== "loading" && (
        <Button
          kind="link"
          label="Not now"
          onPress={() => {
            closed = true;
            setHidden(true);
          }}
        />
      )}
    </Card>
  );
}
