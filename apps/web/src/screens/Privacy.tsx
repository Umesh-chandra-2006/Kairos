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
            <strong>How long they are kept:</strong> {days} days, then deleted automatically. If a recording could not be graded
            (too short, too noisy, not in English), the audio is not stored. The text is kept until you delete your account.
          </li>
          <li>
            <strong>On your device:</strong> a copy stays on your phone or browser until the server has answered, so a lost
            connection does not lose your answer. It is deleted when the answer arrives, when you delete it, when you sign out or
            delete your account, or, after 3 days, the next time you open Kairos. If the app closes while your answer is being graded, a copy can stay on your
            phone until you next open Kairos online.
          </li>
          <li>
            <strong>How to delete them sooner:</strong> Open the answer in History and tap Delete this recording. The audio, its
            transcript, stats and grade are removed from the live server straight away and cannot be brought back. Your streak and XP
            stay, and Kairos keeps only a note that you practised that day. If you told us whether the grade felt fair, that answer stays. Settings, Delete my account removes every recording.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>What Kairos keeps</h2>
        <ul className="privacy">
          <li>Your name, email and password. The password is stored only as a secure hash.</li>
          <li>The names you list (college, companies, projects), so they are spelled right.</li>
          <li>The answers you record, their transcripts, your speaking stats (pace, filler words, pauses) and your grades.</li>
          <li>Your streak, XP, reminder time and time zone, and your answer to the question about upcoming interviews.</li>
          <li>When you open the app, record, replay or answer the one-question survey, so we can see whether daily practice works.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Who sees it</h2>
        <ul className="privacy">
          <li>In the app, only you can play your recordings. The people who run the server could technically reach them.</li>
          <li>
            AssemblyAI, a company in the United States, turns your recording into text on servers in the European Union. It gets the
            recording, your name and the names you list, but not your email. Kairos asks it to delete all of this as soon as the text
            is ready. If that request ever fails, AssemblyAI&apos;s own rules delete the audio within about 2 days and the text after
            about 30 days. A second, free model on the Kairos server listens for ums, pauses and the language, and takes over if
            AssemblyAI is not reachable.
          </li>
          <li>
            Cloudflare, a company in the United States, runs the AI model that grades content and structure. It gets the question and
            the text of your answer, not your recording, email or account details. Anything you say is included, such as your name or
            college. Cloudflare says it does not keep the text after the grade is made, except where the law or its agreements require
            it, and does not train AI models on it. It keeps technical records, such as the time and size of a request.
          </li>
          <li>
            Umesh Chandra Tirumani, who runs Kairos, looks at counts (for example, how many people practised on day 7). They read the
            text of your answers only to check that the grading is fair, and only if you ticked the optional box for it. You can
            untick it in Settings at any time.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>How long it is kept</h2>
        <ul className="privacy">
          <li>Raw audio is deleted after {days} days.</li>
          <li>Transcripts, stats and grades are kept until you delete that recording or your account, so you can see your progress.</li>
          <li>
            Deleting your account (Settings, Delete my account) removes all of it from the live server straight away. For the
            pilot&apos;s numbers, Kairos keeps only a note of your group, time zone, sign-up time and the days you practised, with no
            name, email or answers.
          </li>
          <li>
            Nightly backups hold account details and transcripts, never audio. Each one is deleted after about 16 days, so a deleted
            account, or the text of a deleted recording, can remain in them until then.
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
            {config?.supportContact ? <strong>{config.supportContact}</strong> : <Decide>a contact email</Decide>}.
          </li>
        </ul>
      </section>
    </main>
  );
}
