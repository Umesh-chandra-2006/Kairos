import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { needsSetup, type PathView, type PublicUser } from "@kairos/shared";
import { api, clearAudioCache, errorMessage, onSignedOut } from "./api";
import { cancelReminders, scheduleDailyReminders } from "./reminders";

interface Session {
  /** True until the stored session has been checked. */
  loading: boolean;
  user: PublicUser | null;
  path: PathView | null;
  pathError: string | null;
  setUser: (user: PublicUser | null) => void;
  reloadPath: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [path, setPath] = useState<PathView | null>(null);
  const [pathError, setPathError] = useState<string | null>(null);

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

  // Restore the stored session once.
  useEffect(() => {
    // Replay downloads and half-made recordings left behind if the app was closed.
    void clearAudioCache();
    const unsubscribe = onSignedOut(clear);
    void (async () => {
      try {
        if (await api.hasSession()) setUser(await api.me());
      } catch {
        // No valid session: the app shows the sign-in screen.
      } finally {
        setLoading(false);
      }
    })();
    return unsubscribe;
  }, [clear]);

  // Log every app open (cold start and return from background) and refresh the path.
  const onboarded = user !== null && !needsSetup(user);
  useEffect(() => {
    if (!onboarded) return;
    const opened = () => {
      void api.logEvent("app_open", { client: "mobile" });
      void reloadPath();
    };
    opened();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") opened();
    });
    return () => sub.remove();
  }, [onboarded, user?.id, reloadPath]);

  // Keep the next 7 days of reminders in step with the reminder time and today's rep.
  const reminderTime = user?.reminderTime ?? null;
  const repDone = path?.today.repDone ?? false;
  useEffect(() => {
    if (!onboarded || !path) return;
    void scheduleDailyReminders(reminderTime, repDone);
  }, [onboarded, reminderTime, repDone, path]);

  const value = useMemo<Session>(
    () => ({ loading, user, path, pathError, setUser, reloadPath, signOut, deleteAccount }),
    [loading, user, path, pathError, reloadPath, signOut, deleteAccount],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}
