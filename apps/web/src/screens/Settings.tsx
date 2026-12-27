import { useState, type FormEvent } from "react";
import { GRADER_REVIEW_LABEL, parseNames, PRIVACY_SUMMARY, SPEECH_CREDIT, type PublicUser } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { NamesInput } from "./Onboarding";

interface Props {
  user: PublicUser;
  onUser: (user: PublicUser) => void;
  onBack: () => void;
  onSignedOut: () => void;
}

export function SettingsScreen({ user, onUser, onBack, onSignedOut }: Props) {
  const [reminderTime, setReminderTime] = useState(user.reminderTime ?? "19:00");
  const [saved, setSaved] = useState(false);
  const [names, setNames] = useState(user.speechNames.join(", "));
  const [namesSaved, setNamesSaved] = useState(false);
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<{ ok: boolean; text: string } | null>(null);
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

  async function saveNames(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const updated = await api.updateMe({ speechNames: parseNames(names) });
      onUser(updated);
      setNames(updated.speechNames.join(", "));
      setNamesSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (next !== repeat) {
      setPasswordMessage({ ok: false, text: "The two new passwords are different. Type the same one twice." });
      return;
    }
    setBusy(true);
    setPasswordMessage(null);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setRepeat("");
      setPasswordMessage({ ok: true, text: "Password changed. You are signed out on your other devices." });
    } catch (err) {
      setPasswordMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function setGraderReview(graderReview: boolean) {
    setBusy(true);
    setError(null);
    try {
      onUser(await api.updateMe({ graderReview }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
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

      <form className="card stack" onSubmit={saveNames}>
        <h2>Names</h2>
        <NamesInput
          value={names}
          onChange={(text) => {
            setNames(text);
            setNamesSaved(false);
          }}
        />
        <button className="btn">{namesSaved ? "Saved" : "Save names"}</button>
      </form>

      <form className="card stack" onSubmit={changePassword}>
        <h2>Change password</h2>
        {/* Lets password managers know which account this password belongs to. */}
        <input type="email" value={user.email} autoComplete="username" readOnly hidden />
        <label>
          Current password
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </label>
        <label>
          New password
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
          <span className="hint">At least 8 characters</span>
        </label>
        <label>
          New password again
          <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" minLength={8} required />
        </label>
        {passwordMessage && <p className={passwordMessage.ok ? "hint" : "error"}>{passwordMessage.text}</p>}
        <button className="btn" disabled={busy}>
          Change password
        </button>
      </form>

      <section className="card stack">
        <h2>Your data</h2>
        <ul className="privacy">
          {PRIVACY_SUMMARY.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <a className="link" href="/privacy" target="_blank" rel="noreferrer">
          Full privacy notice
        </a>
        <label className="check">
          <input type="checkbox" checked={user.graderReview} disabled={busy} onChange={(e) => void setGraderReview(e.target.checked)} />
          <span>{GRADER_REVIEW_LABEL}</span>
        </label>
        {!confirming ? (
          <button className="btn danger" onClick={() => setConfirming(true)}>
            Delete my account
          </button>
        ) : (
          <form className="stack" onSubmit={deleteAccount}>
            <p>
              This permanently deletes your account, recordings, transcripts, results, streak and XP. It cannot be undone. For
              its study, Kairos keeps only an anonymous note of which days you practised, with no name, email or answers.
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

      <section className="card stack">
        <h2>Credits</h2>
        <p className="hint">
          {SPEECH_CREDIT.text} {SPEECH_CREDIT.changes}
        </p>
        <a className="link" href={SPEECH_CREDIT.modelUrl} target="_blank" rel="noreferrer">
          The model
        </a>
        <a className="link" href={SPEECH_CREDIT.licenceUrl} target="_blank" rel="noreferrer">
          The CC BY 4.0 licence
        </a>
      </section>

      {error && <p className="error">{error}</p>}
    </main>
  );
}
