import { useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import Constants from "expo-constants";
import { APP_DOWNLOAD_URL, isOlderVersion } from "@kairos/shared";
import { api } from "./api";
import { Button, Card, T, useTheme } from "./ui";

/** Closed by the user: stays away until the app is started again. */
let closed = false;

/** "Update available", at the top of Today. Silent when the server cannot be reached or this app is new enough. */
export function UpdateCard() {
  const t = useTheme();
  const [newest, setNewest] = useState<string | null>(null);
  const [hidden, setHidden] = useState(closed);

  useEffect(() => {
    const look = () => void api.config().then((c) => setNewest(c.latestAppVersion ?? null), () => undefined);
    look();
    // The app can stay open for days.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") look();
    });
    return () => sub.remove();
  }, []);

  if (hidden || !isOlderVersion(Constants.expoConfig?.version, newest)) return null;
  return (
    <Card style={{ borderColor: t.primary }}>
      <T variant="eyebrow">Update available</T>
      <T>Kairos {newest} is ready. Your account and answers stay as they are.</T>
      <Button kind="primary" label="Update" onPress={() => void Linking.openURL(APP_DOWNLOAD_URL).catch(() => undefined)} />
      <Button
        kind="link"
        label="Not now"
        onPress={() => {
          closed = true;
          setHidden(true);
        }}
      />
    </Card>
  );
}
