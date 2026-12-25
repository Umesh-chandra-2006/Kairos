import { useEffect, useState } from "react";
import { PRIVACY_SUMMARY, type AppConfig } from "@kairos/shared";
import { api } from "../api";

/** The full privacy notice, at /privacy. Readable without an account, so it can go in invite messages. */
export function PrivacyScreen({ onBack }: { onBack?: () => void }) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => {
    api.config().then(setConfig, () => undefined);
  }, []);
  const days = config?.audioRetentionDays ?? 30;

  return (
    <main className="page">
      <header className="topbar">
        {onBack ? (
          <button className="link" onClick={onBack}>
            ← Back
          </button>
        ) : (
          <a className="link" href="/">
            ← Kairos
          </a>
        )}
        <span className="eyebrow">Privacy</span>
      </header>
      <h1>Privacy notice</h1>
      <p className="lead">Kairos is a small pilot that helps you practise speaking English for interviews, one 90-second answer a day.</p>

      <section className="card stack">
        <h2>In short</h2>
        <ul className="privacy">
          {PRIVACY_SUMMARY.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section className="card stack">
        <h2>What Kairos keeps</h2>
        <ul className="privacy">
          <li>Your name, email and password. The password is stored only as a secure hash.</li>
          <li>The answers you record, their transcripts, your speaking stats (pace, filler words, pauses) and your grades.</li>
          <li>Your streak, XP, reminder time and time zone, and your answer to the question about upcoming interviews.</li>
          <li>When you open the app, record, replay or answer the one-question survey, so we can see whether daily practice works.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Who sees it</h2>
        <ul className="privacy">
          <li>Your recordings are private to you. Only you can play them.</li>
          <li>Speech-to-text runs on the Kairos server. Your audio is not sent to any other company.</li>
          <li>
            To grade content and structure, the text of your answer and the question (never the audio, your name or your email)
            is sent to an AI model through OpenRouter or Groq. Their free services may keep that text and use it to improve their
            models, so do not say anything private in a rep.
          </li>
          <li>The people running the pilot look only at counts (for example, how many people practised on day 7), not at your answers, unless you ask them for help.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>How long it is kept</h2>
        <ul className="privacy">
          <li>Raw audio is deleted after {days} days.</li>
          <li>Transcripts, stats and grades are kept until you delete your account, so you can see your progress.</li>
          <li>
            Deleting your account (Settings, Delete my account) removes all of it at once. For the pilot&apos;s numbers, Kairos keeps
            only an anonymous note of which days you practised, with no name, email or answers.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Your choices</h2>
        <ul className="privacy">
          <li>Kairos is for people aged 18 and over.</li>
          <li>You can stop at any time, change your password in Settings, and delete your account and data there.</li>
          <li>
            For a copy of your data, a correction or any question:{" "}
            {config?.supportContact ? <strong>{config.supportContact}</strong> : "contact the person who invited you"}.
          </li>
        </ul>
      </section>
    </main>
  );
}
