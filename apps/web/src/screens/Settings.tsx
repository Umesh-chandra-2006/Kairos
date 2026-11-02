import { useState, type FormEvent } from "react";
import type { PublicUser } from "@kairos/shared";
import { api, errorMessage } from "../api";

interface Props {
  user: PublicUser;
  onUser: (user: PublicUser) => void;
  onBack: () => void;
  onSignedOut: () => void;
}

export function SettingsScreen({ user, onUser, onBack, onSignedOut }: Props) {
  const [reminderTime, setReminderTime] = useState(user.reminderTime ?? "19:00");
  const [saved, setSaved] = useState(false);
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveReminder(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      onUser(await api.updateMe({ reminderTime, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function signOut() {
    await api.logout();
    onSignedOut();
  }

  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(password);
      onSignedOut();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <header className="topbar">
        <button className="link" onClick={onBack}>
          ← Back
        </button>
        <span className="eyebrow">Settings</span>
      </header>

      <section className="card stack">
        <h2>Account</h2>
        <p>
          {user.name} · {user.email}
        </p>
        <button className="btn" onClick={() => void signOut()}>
          Sign out
        </button>
      </section>

      <form className="card stack" onSubmit={saveReminder}>
        <h2>Daily reminder</h2>
        <label>
          Remind me at
          <input
            type="time"
            value={reminderTime}
            onChange={(e) => {
              setReminderTime(e.target.value);
              setSaved(false);
            }}
            required
          />
        </label>
        <p className="hint">Reminders are sent by the mobile app.</p>
        <button className="btn">{saved ? "Saved" : "Save"}</button>
      </form>

      <section className="card stack">
        <h2>Your data</h2>
        <p>Recordings are private to you. Audio is deleted after 30 days; transcripts and results are kept.</p>
        {!confirming ? (
          <button className="btn danger" onClick={() => setConfirming(true)}>
            Delete my account
          </button>
        ) : (
          <form className="stack" onSubmit={deleteAccount}>
            <p>
              This permanently deletes your account, recordings, results, streak and XP. It cannot be undone.
            </p>
            <label>
              Enter your password to confirm
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </label>
            <button className="btn danger" disabled={busy}>
              {busy ? "Deleting…" : "Delete everything"}
            </button>
            <button type="button" className="link" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </form>
        )}
      </section>

      {error && <p className="error">{error}</p>}
    </main>
  );
}
