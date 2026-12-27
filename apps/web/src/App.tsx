import { useCallback, useEffect, useState } from "react";
import { createOpenCounter, needsSetup, restoreSession, type PathView, type PublicUser } from "@kairos/shared";
import { api, errorMessage, onSignedOut } from "./api";
import { AuthScreen } from "./screens/Auth";
import { HistoryScreen } from "./screens/History";
import { HomeScreen } from "./screens/Home";
import { OnboardingScreen } from "./screens/Onboarding";
import { PrivacyScreen } from "./screens/Privacy";
import { RepScreen } from "./screens/Rep";
import { ReplayScreen } from "./screens/Replay";
import { SettingsScreen } from "./screens/Settings";
import { TakeScreen } from "./screens/Take";
import { TermsScreen } from "./screens/Terms";

type Screen =
  | { name: "home" }
  | { name: "rep"; lessonId: number }
  | { name: "replay"; unitId: number }
  | { name: "history" }
  | { name: "take"; takeId: number; from: "home" | "history" }
  | { name: "settings" };

const countsAsOpen = createOpenCounter();

export function App() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [path, setPath] = useState<PathView | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: "home" });
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signOut = useCallback(() => {
    setUser(null);
    setPath(null);
    setScreen({ name: "home" });
  }, []);

  const loadPath = useCallback(async () => {
    try {
      setPath(await api.path());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  const restore = useCallback(async () => {
    const found = await restoreSession(api);
    setUnreachable(found.state === "unreachable" ? found.message : null);
    if (found.state === "signed_in") setUser(found.user);
    setLoading(false);
  }, []);

  // Restore the session on load.
  useEffect(() => {
    const unsubscribe = onSignedOut(signOut);
    void restore();
    return unsubscribe;
  }, [signOut, restore]);

  const setUp = user !== null && !needsSetup(user);
  const userId = user?.id;
  // Once signed in and onboarded: log the open and load the path.
  useEffect(() => {
    if (!setUp || userId === undefined) return;
    if (countsAsOpen(userId)) void api.logEvent("app_open", { client: "web" });
    void loadPath();
  }, [userId, setUp, loadPath]);

  // Both are public, so they can be linked from invite messages.
  if (window.location.pathname === "/privacy") return <PrivacyScreen />;
  if (window.location.pathname === "/terms") return <TermsScreen />;
  if (loading) return <main className="page center muted">Loading…</main>;
  if (!user && unreachable) {
    return (
      <main className="page center">
        <h2>Can&apos;t reach Kairos</h2>
        <p className="muted">{unreachable}</p>
        <button className="btn" onClick={() => void restore()}>
          Try again
        </button>
      </main>
    );
  }
  if (!user) return <AuthScreen onSignedIn={setUser} />;
  if (!setUp) return <OnboardingScreen user={user} onDone={setUser} />;

  if (screen.name === "settings") {
    return (
      <SettingsScreen
        user={user}
        onUser={setUser}
        onBack={() => setScreen({ name: "home" })}
        onSignedOut={signOut}
      />
    );
  }

  if (!path) {
    return (
      <main className="page center">
        {error ? (
          <>
            <p className="error">{error}</p>
            <button className="btn" onClick={() => void loadPath()}>
              Try again
            </button>
          </>
        ) : (
          <p className="muted">Loading your path…</p>
        )}
      </main>
    );
  }

  if (screen.name === "rep") {
    return (
      <RepScreen
        userId={user.id}
        path={path}
        lessonId={screen.lessonId}
        onExit={() => {
          setScreen({ name: "home" });
          void loadPath();
        }}
      />
    );
  }

  if (screen.name === "replay") {
    return <ReplayScreen path={path} unitId={screen.unitId} onBack={() => setScreen({ name: "home" })} />;
  }

  if (screen.name === "history") {
    return (
      <HistoryScreen
        onOpenTake={(takeId) => setScreen({ name: "take", takeId, from: "history" })}
        onBack={() => setScreen({ name: "home" })}
      />
    );
  }

  if (screen.name === "take") {
    const { from } = screen;
    return (
      <TakeScreen
        takeId={screen.takeId}
        onBack={() => {
          setScreen(from === "history" ? { name: "history" } : { name: "home" });
          void loadPath();
        }}
      />
    );
  }

  return (
    <HomeScreen
      user={user}
      path={path}
      onStartRep={(lessonId) => setScreen({ name: "rep", lessonId })}
      onReplay={(unitId) => setScreen({ name: "replay", unitId })}
      onHistory={() => setScreen({ name: "history" })}
      onSettings={() => setScreen({ name: "settings" })}
      onOpenTake={(takeId) => setScreen({ name: "take", takeId, from: "home" })}
      onReload={loadPath}
    />
  );
}
