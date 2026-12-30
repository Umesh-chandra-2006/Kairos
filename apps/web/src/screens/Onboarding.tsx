import { useState, type FormEvent } from "react";
import { CONSENT_LABEL, CONSENT_VERSION, GRADER_REVIEW_LABEL, parseNames, PRIVACY_SUMMARY, type CohortGroup, type PublicUser } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { TIME_PATTERN, TimeField } from "./TimeField";

/** Names speech-to-text should expect. Read the text with parseNames. */
export function NamesInput({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  return (
    <label>
      Names you say in answers
      <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder="College, companies, projects" maxLength={1500} rows={3} autoComplete="off" />
      <span className="hint">Put a comma between names. Your own name is already included.</span>
    </label>
  );
}

export function OnboardingScreen({ user, onDone }: { user: PublicUser; onDone: (user: PublicUser) => void }) {
  const [consent, setConsent] = useState(Boolean(user.consentAt) && user.consentVersion >= CONSENT_VERSION);
  const [names, setNames] = useState(user.speechNames.join(", "));
  const [graderReview, setGraderReview] = useState(user.graderReview);
  const [inviteCode, setInviteCode] = useState("");
  const [group, setGroup] = useState<CohortGroup | null>(user.cohortGroup);
  const [reminderTime, setReminderTime] = useState(user.reminderTime ?? "19:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasCode = inviteCode.trim() !== "";
  // A code given at sign-up already set the group: the question is skipped.
  const groupSet = user.cohortGroup !== null;
  const ready = consent && (groupSet || hasCode || group !== null) && TIME_PATTERN.test(reminderTime);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateMe({
        consent: true,
        consentVersion: CONSENT_VERSION,
        speechNames: parseNames(names),
        graderReview,
        ...(groupSet ? {} : hasCode ? { inviteCode: inviteCode.trim() } : group ? { cohortGroup: group } : {}),
        reminderTime,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      onDone(updated);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <h1>Welcome, {user.name}</h1>
      <p className="lead">
        {user.onboarded
          ? "What happens to your recordings has changed. Please read it again before your next rep."
          : `${groupSet ? "Three" : "Four"} quick things before your first rep.`}
      </p>

      <form className="stack" onSubmit={submit}>
        <section className="card stack">
          <h2>1. Recording and privacy</h2>
          <p>Kairos records your spoken answer so it can be graded.</p>
          <ul className="privacy hint">
            {PRIVACY_SUMMARY.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <a className="link" href="/privacy" target="_blank" rel="noreferrer">
            Read the full privacy notice
          </a>
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{CONSENT_LABEL}</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={graderReview} onChange={(e) => setGraderReview(e.target.checked)} />
            <span>{GRADER_REVIEW_LABEL}</span>
          </label>
        </section>

        {!groupSet && (
        <section className="card stack">
          <h2>2. About you</h2>
          <p>Do you have placement or job interviews in the next 3 months?</p>
          <div className="choice-row">
            <button type="button" className={`btn ${group === "A" && !hasCode ? "selected" : ""}`} disabled={hasCode} onClick={() => setGroup("A")}>
              Yes
            </button>
            <button type="button" className={`btn ${group === "B" && !hasCode ? "selected" : ""}`} disabled={hasCode} onClick={() => setGroup("B")}>
              No
            </button>
          </div>
          <label>
            Have an invite code? (optional)
            <input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} maxLength={64} autoCapitalize="none" />
          </label>
        </section>
        )}

        <section className="card stack">
          <h2>{groupSet ? "2" : "3"}. Daily reminder</h2>
          <p>When should we remind you to do your rep?</p>
          <TimeField label="Or type a time (24-hour, HH:MM)" value={reminderTime} onChange={setReminderTime} />
          <p className="hint">Reminders are sent by the phone app. On the web, this is saved for when you install it.</p>
        </section>

        <section className="card stack">
          <h2>{groupSet ? "3" : "4"}. Names (optional)</h2>
          <p>Speech-to-text often gets names wrong. List the ones you use in answers and Kairos will listen for them.</p>
          <NamesInput value={names} onChange={setNames} />
        </section>

        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={!ready || busy}>
          {busy ? "Saving…" : "Start"}
        </button>
      </form>
    </main>
  );
}
