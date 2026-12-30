import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { createOpenCounter, needsSetup, restoreSession, type PathView, type PublicUser } from "@kairos/shared";
import { api, clearAudioCache, errorMessage, onSignedOut } from "./api";
import { cancelReminders, scheduleDailyReminders } from "./reminders";

interface Session {
  /** True until the stored session has been checked. */
  loading: boolean;
  /** Set when the user is signed in but Kairos could not be reached at start. */
  unreachable: string | null;
  retry: () => Promise<void>;
  user: PublicUser | null;
  path: PathView | null;
  pathError: string | null;
  setUser: (user: PublicUser | null) => void;
  reloadPath: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  /** The first-time tour is open. */
  touring: boolean;
  setTouring: (on: boolean) => void;
}

const countsAsOpen = createOpenCounter();

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [path, setPath] = useState<PathView | null>(null);
  const [pathError, setPathError] = useState<string | null>(null);
  const [touring, setTouring] = useState(false);

  const reloadPath = useCallback(async () => {
    try {
      setPath(await api.path());
      setPathError(null);
    } catch (err) {
      setPathError(errorMessage(err));
    }
  }, []);

  const clear = useCallback(() => {
    setUser(null);
    setPath(null);
    setTouring(false);
    void cancelReminders();
  }, []);

  const signOut = useCallback(async () => {
    await api.logout(); // also deletes the recordings kept on this phone
    clear();
  }, [clear]);

  const deleteAccount = useCallback(
    async (password: string) => {
      await api.deleteAccount(password);
      clear();
    },
    [clear],
  );

  const restore = useCallback(async () => {
    const found = await restoreSession(api);
    setUnreachable(found.state === "unreachable" ? found.message : null);
    if (found.state === "signed_in") setUser(found.user);
    setLoading(false);
  }, []);

  // Coming back to the app after switching the internet on tries again by itself.
  useEffect(() => {
    if (!unreachable) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void restore();
    });
    return () => sub.remove();
  }, [unreachable, restore]);

  // Restore the stored session once.
  useEffect(() => {
    // Replay downloads and half-made recordings left behind if the app was closed.
    void clearAudioCache();
    const unsubscribe = onSignedOut(clear);
    void restore();
    return unsubscribe;
  }, [clear, restore]);

  // Log each visit once and refresh the path on every return to the app.
  const userId = user?.id;
  const onboarded = user !== null && !needsSetup(user);
  useEffect(() => {
    if (!onboarded || userId === undefined) return;
    const opened = () => {
      if (countsAsOpen(userId)) void api.logEvent("app_open", { client: "mobile" });
      void reloadPath();
    };
    opened();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") opened();
    });
    return () => sub.remove();
  }, [onboarded, userId, reloadPath]);

  // Keep the next 7 days of reminders in step with the reminder time and today's rep.
  const reminderTime = user?.reminderTime ?? null;
  const repDone = path?.today.repDone ?? false;
  useEffect(() => {
    if (!onboarded || !path) return;
    void scheduleDailyReminders(reminderTime, repDone);
  }, [onboarded, reminderTime, repDone, path]);

  const value = useMemo<Session>(
    () => ({ loading, unreachable, retry: restore, user, path, pathError, setUser, reloadPath, signOut, deleteAccount, touring, setTouring }),
    [loading, unreachable, restore, user, path, pathError, reloadPath, signOut, deleteAccount, touring],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}
