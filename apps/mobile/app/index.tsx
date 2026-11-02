import { ActivityIndicator } from "react-native";
import { AuthView } from "../src/screens/AuthView";
import { HomeView } from "../src/screens/HomeView";
import { OnboardingView } from "../src/screens/OnboardingView";
import { useSession } from "../src/session";
import { Screen } from "../src/ui";

/** The gate: sign-in, then onboarding, then the path. */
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
  if (!user.onboarded) return <OnboardingView />;
  return <HomeView />;
}
