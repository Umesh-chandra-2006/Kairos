import type { ReactNode } from "react";
import { CONTACT_EMAIL } from "@kairos/shared";

/** Something only the person running Kairos can decide. Shown highlighted, so it cannot go live unnoticed. */
export function Decide({ children }: { children: ReactNode }) {
  return <mark className="decide">[To decide: {children}]</mark>;
}

/** The terms, at /terms. Readable without an account. */
export function TermsScreen() {
  return (
    <main className="page">
      <header className="topbar">
        <a className="link" href="/">
          ← Kairos
        </a>
        <span className="eyebrow">Terms</span>
      </header>
      <h1>Terms of Service</h1>
      <p className="hint">
        Last updated: <Decide>the day the first invite goes out</Decide>
      </p>
      <p className="lead">Kairos is a small, free pilot. By creating an account you agree to these terms.</p>

      <section className="card stack">
        <h2>Who runs Kairos</h2>
        <p>
          Kairos is run by Umesh Chandra Tirumani, an individual in Hyderabad, India. There is no company behind it. In these terms,
          &quot;we&quot; means them.
        </p>
      </section>

      <section className="card stack">
        <h2>What it is</h2>
        <ul className="privacy">
          <li>One spoken answer of up to 90 seconds a day. You get three bands (Needs Work, Solid or Strong) and one thing to work on.</li>
          <li>It is a 4-week test. It may change, pause or end, and it can lose data. Do not rely on it as your only record of anything.</li>
          <li>It is free. There is nothing to buy.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Who can use it</h2>
        <ul className="privacy">
          <li>
            You must be 18 or over, and confirm it when you sign up.
          </li>
          <li>You need an invite. Please do not pass your code on without asking us.</li>
          <li>Keep your password to yourself, and give an email address that is really yours.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Your answers belong to you</h2>
        <ul className="privacy">
          <li>You own what you record. You let us store it, have AssemblyAI turn it into text and have an AI model grade that text, only to run Kairos for you.</li>
          <li>We do not publish your answers or sell them.</li>
          <li>Record only yourself, and do not say anything secret or private about yourself, another person or an employer.</li>
          <li>
            What happens to your recordings, how long they are kept and how to delete them is in the{" "}
            <a href="/privacy">privacy notice</a>.
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>About the grades</h2>
        <ul className="privacy">
          <li>Pace, pauses and filler words are measured by software. Content and structure are judged by an AI model. Both can be wrong, and they can mishear accents and names.</li>
          <li>The grades are for practice. They are not a qualification and do not promise a job or an interview.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Please do not</h2>
        <ul className="privacy">
          <li>break the law with it, or upload anything abusive;</li>
          <li>try to get into other people&apos;s accounts, overload the service, or use bots on it.</li>
        </ul>
        <p>We may pause or close an account that does this. You can stop at any time and delete your account in Settings.</p>
      </section>

      <section className="card stack">
        <h2>If something goes wrong</h2>
        <p>
          Kairos comes as it is, without a guarantee that it is always available or correct. As far as the law allows, we are not
          liable for losses from using it. Nothing here takes away rights the law gives you.
        </p>
        <p>
          The law of India applies, and disputes go to the courts of Hyderabad.
        </p>
      </section>

      <section className="card stack">
        <h2>Changes and contact</h2>
        <p>If these terms change in a way that matters, we will tell you before the change applies.</p>
        <p>
          Questions: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </main>
  );
}
