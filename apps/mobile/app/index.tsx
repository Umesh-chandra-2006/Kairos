import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Redirect } from "expo-router";
import { needsSetup } from "@kairos/shared";
import { AuthView } from "../src/screens/AuthView";
import { OnboardingView } from "../src/screens/OnboardingView";
import { useSession } from "../src/session";
import { Button, Screen, T } from "../src/ui";

/** The gate: sign-in, then onboarding, then the tabs. */
export default function Index() {
  const { loading, user, unreachable, retry } = useSession();
  const [busy, setBusy] = useState(false);
  if (loading) {
    return (
      <Screen scroll={false}>
        <ActivityIndicator style={{ flex: 1 }} />
      </Screen>
    );
  }
  if (!user && unreachable) {
    const again = async () => {
      setBusy(true);
      await retry();
      setBusy(false);
    };
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
          <T variant="title">Can&apos;t reach Kairos</T>
          <T variant="muted">{unreachable}</T>
          <Button kind="primary" label="Try again" busy={busy} onPress={() => void again()} />
        </View>
      </Screen>
    );
  }
  if (!user) return <AuthView />;
  if (needsSetup(user)) return <OnboardingView />;
  return <Redirect href="/today" />;
}
