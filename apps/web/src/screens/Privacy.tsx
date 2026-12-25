import { useEffect, useState } from "react";
import { PRIVACY_SUMMARY, type AppConfig } from "@kairos/shared";
import { api } from "../api";
import { Decide } from "./Terms";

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
        <h2>Your voice recordings</h2>
        <ul className="privacy">
          <li>
            <strong>Where they go:</strong> from your phone or browser, over an encrypted connection, to the Kairos server. It is
            rented from <Decide>the hosting company and region, for example Oracle Cloud, Mumbai</Decide>.
          </li>
          <li>
            <strong>How long they are kept:</strong> {days} days, then deleted automatically. A recording that could not be graded
            (too short, too noisy, not in English) is not stored on the server at all.
          </li>
          <li>
            <strong>On your device:</strong> if a recording could not be sent, a copy stays there so you can send it again. It is
            removed once it is sent or you discard it. Signing out of the phone app also removes it; in a browser, discard it or
            clear the site&apos;s data. After 3 days it is no longer offered for sending.
          </li>
          <li>
            <strong>How to delete them sooner:</strong> Settings, Delete my account removes every recording straight away. There is
            no button yet to delete just one: ask us and we will do it <Decide>agree to do this by hand, or have it built</Decide>.
          </li>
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
          <li>In the app, only you can play your recordings. The people who run the server could technically reach them.</li>
          <li>Speech-to-text runs on the Kairos server. Your audio is not sent to any AI company.</li>
          <li>
            To grade content and structure, the text of your answer and the question are sent to an AI model through OpenRouter or
            Groq. The audio and your account details are not sent, but anything you say is, including your name if you introduce
            yourself. Their free services may keep that text and use it to improve their
            models, so do not say anything private in a rep.
          </li>
          <li>
            The people running the pilot look only at counts (for example, how many people practised on day 7), not at your answers,
            unless you ask them for help <Decide>keep this promise, or say you will read some answers to check the grader</Decide>.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>How long it is kept</h2>
        <ul className="privacy">
          <li>Raw audio is deleted after {days} days.</li>
          <li>Transcripts, stats and grades are kept until you delete your account, so you can see your progress.</li>
          <li>
            Deleting your account (Settings, Delete my account) removes all of it from the live server straight away. For the
            pilot&apos;s numbers, Kairos keeps only a note of your group, time zone, sign-up time and the days you practised, with no
            name, email or answers.
          </li>
          <li>
            Nightly backups hold account details and transcripts, never audio. Each one is deleted after about 16 days, so a deleted
            account can remain in them until then.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Your choices</h2>
        <ul className="privacy">
          <li>Kairos is for people aged 18 and over.</li>
          <li>
            The rules for using Kairos are in the <a href="/terms">terms of service</a>.
          </li>
          <li>You can stop at any time, change your password in Settings, and delete your account and data there.</li>
          <li>
            For a copy of your data, a correction or any question:{" "}
            {config?.supportContact ? <strong>{config.supportContact}</strong> : <Decide>set SUPPORT_CONTACT on the server</Decide>}.
          </li>
        </ul>
      </section>
    </main>
  );
}
