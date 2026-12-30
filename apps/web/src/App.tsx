import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createOpenCounter, needsSetup, restoreSession, TOUR_STEPS, type PathView, type PublicUser, type TabName } from "@kairos/shared";
import { api, errorMessage, onSignedOut } from "./api";
import { AuthScreen } from "./screens/Auth";
import { HistoryScreen } from "./screens/History";
import { TodayScreen } from "./screens/Home";
import { OnboardingScreen } from "./screens/Onboarding";
import { PracticeScreen } from "./screens/Practice";
import { PrivacyScreen } from "./screens/Privacy";
import { ProfileScreen } from "./screens/Profile";
import { ProgressScreen } from "./screens/Progress";
import { RepScreen } from "./screens/Rep";
import { ReplayScreen } from "./screens/Replay";
import { SettingsScreen } from "./screens/Settings";
import { TakeScreen } from "./screens/Take";
import { TermsScreen } from "./screens/Terms";
import { Tour } from "./Tour";
import { Icon } from "./ui";

/** What is open on top of the tabs, if anything. Leaving it goes back to the tab it was opened from. */
type Screen = { name: "rep"; lessonId: number } | { name: "replay"; unitId: number } | { name: "take"; takeId: number } | { name: "settings" };

/** The five tabs: at the bottom on phones, on the left on computers. */
function Shell({ tab, onTab, path, pushed, children }: { tab: TabName; onTab: (tab: TabName) => void; path: PathView; pushed: boolean; children: ReactNode }) {
  return (
    <div className={`shell ${pushed ? "pushed" : ""}`}>
      <nav className="nav" aria-label="Main">
        <div className="logo">
          <img src="/kairos-symbol.svg" alt="" width="32" height="32" />
          Kairos
        </div>
        {TOUR_STEPS.map(({ tab: name }) => (
          <button key={name} className={name === tab ? "on" : ""} aria-current={name === tab ? "page" : undefined} onClick={() => onTab(name)}>
            <Icon name={name} />
            {name}
          </button>
        ))}
        <span className="pill">🔥 {path.progress.streak}-day streak</span>
      </nav>
      {children}
    </div>
  );
}

const countsAsOpen = createOpenCounter();

export function App() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [path, setPath] = useState<PathView | null>(null);
  const [screen, setScreen] = useState<Screen | null>(null);
  const [tab, setTab] = useState<TabName>("today");
  const [touring, setTouring] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signOut = useCallback(() => {
    setUser(null);
    setPath(null);
    setScreen(null);
    setTab("today");
    setTouring(false);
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

  // The tour opens by itself once for each account, after the first rep, never over anything else.
  const tourDue = setUp && !user.tourSeen && !screen && !touring && tab === "today" && (path?.progress.xp ?? 0) > 0;
  useEffect(() => {
    if (!tourDue) return;
    const timer = setTimeout(() => setTouring(true), 700);
    return () => clearTimeout(timer);
  }, [tourDue]);
  useEffect(() => {
    window.scrollTo(0, 0); // in braces: newer browsers return a promise here, which React would take for a clean-up
  }, [tab, screen]);

  function closeTour() {
    setTouring(false);
    setTab("today");
    if (!user || user.tourSeen) return;
    setUser({ ...user, tourSeen: true });
    // If this does not arrive, the tour simply shows once more another day.
    void api.updateMe({ tourSeen: true }).catch(() => undefined);
  }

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

  const back = () => {
    setScreen(null);
    void loadPath();
  };
  if (screen?.name === "rep") return <RepScreen userId={user.id} path={path} lessonId={screen.lessonId} onExit={back} />;

  const openTab = (next: TabName) => {
    setScreen(null);
    if (next !== tab) setTab(next);
    void loadPath();
  };
  const startRep = (lessonId: number) => setScreen({ name: "rep", lessonId });
  const openTake = (takeId: number) => setScreen({ name: "take", takeId });

  let content: ReactNode;
  if (screen?.name === "settings") {
    content = <SettingsScreen user={user} onUser={setUser} onBack={back} onSignedOut={signOut} />;
  } else if (screen?.name === "replay") {
    content = <ReplayScreen path={path} unitId={screen.unitId} onBack={back} />;
  } else if (screen?.name === "take") {
    content = <TakeScreen key={screen.takeId} takeId={screen.takeId} path={path} onBack={back} />;
  } else {
    content = (
      <main className="tab-page">
        {tab === "today" && <TodayScreen user={user} path={path} onStartRep={startRep} onOpenTake={openTake} onReload={loadPath} />}
        {tab === "practice" && (
          <PracticeScreen path={path} onStartRep={startRep} onOpenTake={openTake} />
        )}
        {tab === "progress" && <ProgressScreen path={path} />}
        {tab === "history" && <HistoryScreen path={path} onOpenTake={openTake} onReplay={(unitId) => setScreen({ name: "replay", unitId })} />}
        {tab === "profile" && (
          <ProfileScreen user={user} onUser={setUser} path={path} onSettings={() => setScreen({ name: "settings" })} onTour={() => setTouring(true)} onSignedOut={signOut} />
        )}
      </main>
    );
  }
  return (
    <Shell tab={tab} onTab={openTab} path={path} pushed={screen !== null}>
      {content}
      {touring && <Tour onTab={setTab} onClose={closeTour} />}
    </Shell>
  );
}
