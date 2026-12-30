import { useEffect, useState, type FormEvent } from "react";
import { parseNames, type PathView, type PublicUser } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { setAppearance, useAppearance, type Appearance } from "../appearance";
import { Chevron, Stat } from "../ui";
import { NamesInput } from "./Onboarding";

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

function NamesCard({ user, onUser }: { user: PublicUser; onUser: (user: PublicUser) => void }) {
  const [names, setNames] = useState(user.speechNames.join(", "));
  const [state, setState] = useState<"idle" | "busy" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setState("busy");
    setError(null);
    try {
      const updated = await api.updateMe({ speechNames: parseNames(names) });
      onUser(updated);
      setNames(updated.speechNames.join(", "));
      setState("saved");
    } catch (err) {
      setError(errorMessage(err));
      setState("idle");
    }
  }

  return (
    <form className="card stack" onSubmit={save}>
      <NamesInput
        value={names}
        onChange={(text) => {
          setNames(text);
          setState("idle");
        }}
      />
      {error && <p className="error">{error}</p>}
      <button className="btn" disabled={state === "busy"}>
        {state === "saved" ? "Saved" : "Save names"}
      </button>
    </form>
  );
}

interface Props {
  user: PublicUser;
  onUser: (user: PublicUser) => void;
  path: PathView;
  onSettings: () => void;
  onTour: () => void;
  onSignedOut: () => void;
}

export function ProfileScreen({ user, onUser, path, onSettings, onTour, onSignedOut }: Props) {
  const appearance = useAppearance();
  const [reps, setReps] = useState<number | null>(null);
  useEffect(() => {
    api.progress().then((p) => setReps(p.totalReps), () => undefined);
  }, []);
  return (
    <div className="narrow">
      <div className="who" data-tour="profile">
        <span className="initials" aria-hidden>
          {initials(user.name)}
        </span>
        <div>
          <h1 className="name">{user.name}</h1>
          <p className="hint">{user.email}</p>
        </div>
      </div>
      <section className="stats">
        <Stat value={path.progress.streak} label="streak" />
        <Stat value={path.progress.longestStreak} label="longest" />
        <Stat value={reps ?? "–"} label="reps done" />
      </section>
      <p className="eyebrow">Preferences</p>
      <section className="card stack">
        <p className="strong">Appearance</p>
        <div className="row">
          {APPEARANCES.map(({ value, label }) => (
            <button key={value} className={`btn small ${appearance === value ? "selected" : ""}`} aria-pressed={appearance === value} onClick={() => setAppearance(value)}>
              {label}
            </button>
          ))}
        </div>
        <p className="hint">System follows this device&apos;s light or dark setting.</p>
      </section>
      <NamesCard user={user} onUser={onUser} />

      <p className="eyebrow">Account</p>
      <section className="card links">
        <button onClick={onSettings}>
          <span>
            <strong>Settings</strong>
            <span className="hint">Reminder, password, your data</span>
          </span>
          <Chevron />
        </button>
        <button onClick={onTour}>
          <span>
            <strong>Take the tour</strong>
            <span className="hint">A short walk through the five tabs</span>
          </span>
          <Chevron />
        </button>
        <a href="/privacy" target="_blank" rel="noreferrer">
          <strong>Privacy notice</strong>
          <Chevron />
        </a>
        <a href="/terms" target="_blank" rel="noreferrer">
          <strong>Terms of service</strong>
          <Chevron />
        </a>
      </section>
      <button className="btn danger" onClick={() => void api.logout().then(onSignedOut)}>
        Sign out
      </button>
    </div>
  );
}
