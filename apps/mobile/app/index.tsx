import { ActivityIndicator } from "react-native";
import { Redirect } from "expo-router";
import { needsSetup } from "@kairos/shared";
import { AuthView } from "../src/screens/AuthView";
import { OnboardingView } from "../src/screens/OnboardingView";
import { useSession } from "../src/session";
import { Screen } from "../src/ui";

/** The gate: sign-in, then onboarding, then the tabs. */
export default function Index() {
  const { loading, user } = useSession();
  if (loading) {
    return (
      <Screen scroll={false}>
        <ActivityIndicator style={{ flex: 1 }} />
      </Screen>
    );
  }
  if (!user) return <AuthView />;
  if (needsSetup(user)) return <OnboardingView />;
  return <Redirect href="/today" />;
}
