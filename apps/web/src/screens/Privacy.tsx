import { useEffect, useState } from "react";
import { CONTACT_EMAIL, PRIVACY_SUMMARY, type AppConfig } from "@kairos/shared";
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
            <strong>Where they go:</strong> from your phone or browser, over an encrypted connection, to the Kairos server.
          </li>
          <li>
            <strong>How long they are kept:</strong> {days} days, then deleted automatically within a few hours. If you are asked to
            record again (too short, too noisy, not in English), Kairos keeps neither that audio nor its text, only that it happened and why.
          </li>
          <li>
            <strong>Who can hear them:</strong> you. Other users cannot. The person who runs Kairos can reach the files on the server,
            and opens one only to fix a problem or when you ask for help.
          </li>
          <li>
            <strong>On your device:</strong> a copy stays on your phone or browser until the server has answered, so a lost
            connection does not lose your answer. It is deleted when the answer arrives, when you delete it, when you sign out or
            delete your account, or, after 3 days, the next time you open Kairos. If the app closes while your answer is being sent, a
            copy can stay on your phone until you next open Kairos online. The Android app does not put its data in your Google backup.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>What Kairos keeps</h2>
        <ul className="privacy">
          <li>Your name, email and password. The password is stored only as a secure hash.</li>
          <li>The names you add for correct spelling (college, companies, projects).</li>
          <li>The text of your answers, your speaking stats (pace, filler words, pauses), your grades and tips.</li>
          <li>Your streak, XP, reminder time and time zone, your answer to the question about upcoming interviews, and what you agreed to and when.</li>
          <li>When you open the app, record, replay or answer the one-question survey, so we can see whether daily practice works.</li>
        </ul>
        <p>All of this is kept until you delete it. Kairos has no ads and no tracking or crash-report service.</p>
      </section>

      <section className="card stack">
        <h2>Other companies that receive something</h2>
        <ul className="privacy">
          <li>
            <strong>AssemblyAI</strong> (United States) turns your recording into text on servers in the European Union. It gets the
            recording, your name and the names you added, not your email. It says it does not train on them. Kairos asks it to delete its
            copy as soon as the text is ready, and keeps asking until that is confirmed. If that ever failed, AssemblyAI&apos;s own rules
            delete the audio within about 2 days and the text after about 30 days. It keeps some technical records for billing.
          </li>
          <li>
            <strong>Cloudflare</strong> (United States) runs the AI model that grades content and structure. It gets the question and the
            text of your answer, not your recording, email or account details. Personal details you say are included. Cloudflare says it
            does not train on the text, and does not keep it after grading except where the law or its agreements require it. It keeps
            technical records, such as the time and size of a request.
          </li>
          <li>
            <strong>Oracle</strong> (United States) rents Kairos its server, in{" "}
            <Decide>the server&apos;s city and country, for example Mumbai, India</Decide>. Everything Kairos keeps, and the backups, are
            stored there.
          </li>
          <li>
            <strong>Expo</strong> (United States) hosts the download of the Android app, so it sees that a device downloads it and from
            which internet address. It gets nothing you record or type in Kairos.
          </li>
          <li>
            <strong>Google</strong> runs the mailbox behind our contact address, so it receives what you write to us there.
          </li>
        </ul>
        <p>
          Pace, filler words and pauses are measured on the Kairos server. Daily reminders are set on your phone, not sent by a company.
          Kairos sends you no emails by itself. If something breaks, the person who runs Kairos gets a message with counts only, never a
          name or an answer.
        </p>
      </section>

      <section className="card stack">
        <h2>Who at Kairos sees it</h2>
        <p>
          Umesh Chandra Tirumani runs Kairos alone. They look at counts (for example, how many people practised on day 7) and at the list
          of accounts. They read the text of your answers to check that the grading is fair only if you ticked the optional box for it,
          which you can untick in Settings. Otherwise they open a recording or its text only to fix a problem or when you ask for help.
        </p>
      </section>

      <section className="card stack">
        <h2>How to delete it</h2>
        <ul className="privacy">
          <li>
            <strong>One recording:</strong> History, open the answer, Delete this recording. The audio, text, stats and grade are removed
            from the server straight away and cannot be brought back. This also works after the audio is gone. Your streak and XP stay, and
            Kairos keeps only a note that you practised that day and on which question. If you told us whether the grade felt fair, that
            answer stays.
          </li>
          <li>
            <strong>Everything:</strong> Settings, Delete my account. For the pilot&apos;s numbers, Kairos then keeps only your group, time
            zone, sign-up and deletion time and the days you practised, with no name, email or answers.
          </li>
          <li>
            <strong>If you cannot open the app:</strong> write to us from the email address of your account.
          </li>
          <li>
            <strong>Backups:</strong> made every night, with account details and the text of answers, never audio. They are on the same
            server, and now and then a copy is on the computer of the person who runs Kairos. Each is deleted after about 16 days, so
            something you deleted can remain in them until then.
          </li>
          <li>If Kairos closes, we delete all recordings, answers, accounts and backups within 30 days.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Age, questions and contact</h2>
        <ul className="privacy">
          <li>You must be 18 or older to use Kairos.</li>
          <li>
            The rules for using Kairos are in the <a href="/terms">terms of service</a>.
          </li>
          <li>
            For a copy of your data, a correction, a deletion or any question, write to{" "}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </li>
        </ul>
      </section>
    </main>
  );
}
