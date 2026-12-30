import type { PathView, PublicUser } from "@kairos/shared";
import { api } from "../api";
import { setAppearance, useAppearance, type Appearance } from "../appearance";
import { Stat } from "../ui";

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

interface Props {
  user: PublicUser;
  path: PathView;
  onSettings: () => void;
  onTour: () => void;
  onSignedOut: () => void;
}

export function ProfileScreen({ user, path, onSettings, onTour, onSignedOut }: Props) {
  const appearance = useAppearance();
  return (
    <div className="narrow">
      <div className="who" data-tour="profile">
        <span className="initials" aria-hidden>
          {initials(user.name)}
        </span>
        <div>
          <h1>{user.name}</h1>
          <p className="hint">{user.email}</p>
        </div>
      </div>
      <section className="stats">
        <Stat value={path.progress.streak} label="streak" />
        <Stat value={path.progress.longestStreak} label="longest" />
        <Stat value={path.progress.xp} label="XP" />
      </section>
      <section className="card stack">
        <h2>Appearance</h2>
        <div className="row">
          {APPEARANCES.map(({ value, label }) => (
            <button key={value} className={`btn small ${appearance === value ? "selected" : ""}`} aria-pressed={appearance === value} onClick={() => setAppearance(value)}>
              {label}
            </button>
          ))}
        </div>
        <p className="hint">System follows this device&apos;s light or dark setting.</p>
      </section>
      <section className="card links">
        <button onClick={onSettings}>
          <span>
            <strong>Settings</strong>
            <span className="hint">Reminder, names, password, your data</span>
          </span>
          <span aria-hidden>›</span>
        </button>
        <button onClick={onTour}>
          <span>
            <strong>Take the tour</strong>
            <span className="hint">A short walk through the five tabs</span>
          </span>
          <span aria-hidden>›</span>
        </button>
        <a href="/privacy" target="_blank" rel="noreferrer">
          <strong>Privacy notice</strong>
          <span aria-hidden>›</span>
        </a>
        <a href="/terms" target="_blank" rel="noreferrer">
          <strong>Terms of service</strong>
          <span aria-hidden>›</span>
        </a>
      </section>
      <button className="btn danger" onClick={() => void api.logout().then(onSignedOut)}>
        Sign out
      </button>
    </div>
  );
}
