import { useCallback, useEffect, useRef, useState } from "react";
import { checkWaiting, findLesson, lastAnswer, type PathView, type PublicUser, type SubmitTakeResult, type Waiting } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { Player } from "../Player";
import { BandChip, shortDate, Stat } from "../ui";
import { loadUnsent, removeUnsent, seenHeldTakes, type UnsentRecording } from "../unsent";

interface Props {
  user: PublicUser;
  path: PathView;
  onStartRep: (lessonId: number) => void;
  onOpenTake: (takeId: number) => void;
  onReload: () => Promise<void>;
}

/** A recording the server has not answered for yet (kept on this device), with a button to send it. */
function UnsentCard({
  userId,
  onSent,
  onArrived,
}: {
  userId: number;
  onSent: (takeId: number | null, message?: string) => void;
  /** A rep the server had already dealt with; null when only its result is not known here. */
  onArrived: (result: SubmitTakeResult | null) => void;
}) {
  const [waiting, setWaiting] = useState<Waiting<UnsentRecording>>({ state: "clear" });
  const arrived = useRef(onArrived);
  arrived.current = onArrived;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    const found = await checkWaiting({
      load: () => loadUnsent(userId),
      ask: (clientKey) => api.sent(clientKey),
      forget: removeUnsent,
      onArrived: (result) => arrived.current(result),
    });
    setWaiting((before) => {
      // The rep screen heard the answer first and removed its copy.
      if (before.state === "grading" && found.state === "clear") arrived.current(null);
      return found;
    });
  }, [userId]);

  useEffect(() => {
    void check();
  }, [check]);
  useEffect(() => {
    if (waiting.state !== "grading") return;
    const timer = setTimeout(() => void check(), 5_000);
    return () => clearTimeout(timer);
  }, [waiting, check]);

  if (waiting.state === "clear") return null;
  const unsent = waiting.recording;
  if (waiting.state === "grading") {
    return (
      <section className="card stack">
        <p className="muted center">Kairos has your last rep and is grading it…</p>
      </section>
    );
  }

  async function send(recording: UnsentRecording) {
    setBusy(true);
    setError(null);
    try {
      const result = await api.submitTake(recording.lessonId, recording.audio, recording.clientKey, recording.savedAt);
      await removeUnsent(recording.clientKey);
      await check();
      onSent(result.status === "retry" ? null : result.take.id, result.status === "retry" ? result.message : undefined);
    } catch (err) {
      // The rep screen may have finished sending it in the meantime.
      const next = await loadUnsent(userId);
      if (next?.clientKey === recording.clientKey) setError(errorMessage(err));
      else onSent(null);
      await check();
    } finally {
      setBusy(false);
    }
  }

  async function discard(recording: UnsentRecording) {
    await removeUnsent(recording.clientKey);
    await check();
  }

  return (
    <section className="card stack gold-card">
      <p className="eyebrow">Not sent yet</p>
      <p>
        Kairos does not have your recording from{" "}
        {new Date(unsent.savedAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })} yet. It is saved on this
        device.
      </p>
      {error && <p className="error">{error}</p>}
      <button className="btn primary" disabled={busy} onClick={() => void send(unsent)}>
        {busy ? "Sending… this can take a minute" : "Send it now"}
      </button>
      <button className="link" disabled={busy} onClick={() => void discard(unsent)}>
        Delete it
      </button>
    </section>
  );
}

const DAY_SECONDS = 24 * 60 * 60;

/** Counts down to midnight on this device, when today's rep closes and the next one opens. */
function Countdown({ done }: { done: boolean }) {
  const left = () => {
    const now = new Date();
    return DAY_SECONDS - (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
  };
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(left()), 1000);
    return () => clearInterval(timer);
  }, []);
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return (
    <span className="countdown">
      {done ? "Next rep" : "Resets"} {two(seconds / 3600)}:{two((seconds / 60) % 60)}:{two(seconds % 60)}
    </span>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** Today: the one rep, the streak and the newest answer. Everything else is in Practice. */
export function TodayScreen({ user, path, onStartRep, onOpenTake, onReload }: Props) {
  const today = path.today.lessonId ? findLesson(path, path.today.lessonId) : null;
  const last = lastAnswer(path);
  const [notice, setNotice] = useState<string | null>(null);
  const [arrived, setArrived] = useState<number | null>(null);
  const seen = seenHeldTakes();
  const ready = path.heldTakes.filter((t) => t.status === "graded" && !seen.has(t.takeId));
  const waiting = path.heldTakes.filter((t) => t.status === "pending");
  // A grade on its way: look again now and then while this screen is open, so "Feedback ready" appears by itself.
  const gradeSoon = path.heldTakes.some((t) => t.soon);
  const reload = useRef(onReload);
  reload.current = onReload;
  useEffect(() => {
    if (!gradeSoon) return;
    const timer = setInterval(() => void reload.current(), 15_000);
    return () => clearInterval(timer);
  }, [gradeSoon]);

  return (
    <>
      <div className="split">
        <div>
          <p className="hint">{greeting()}</p>
          <h1 className="name">{user.name}</h1>
        </div>
        <span className="pill only-phone">🔥 {path.progress.streak}-day streak</span>
      </div>

      <div className="grid today-grid">
        <div className="col">
          <UnsentCard
            userId={user.id}
            onSent={(takeId, message) => {
              void onReload();
              if (takeId !== null) onOpenTake(takeId);
              else setNotice(message ?? null);
            }}
            onArrived={(result) => {
              void onReload();
              if (result?.status === "retry") setNotice(result.message);
              else if (result) setArrived(result.take.id);
            }}
          />
          {arrived !== null && (
            <section className="card stack notice-card">
              <p className="eyebrow">Your last rep arrived</p>
              <p>It was sent before the page closed, and it counts.</p>
              <button className="btn primary" onClick={() => onOpenTake(arrived)}>
                See my feedback
              </button>
            </section>
          )}
          {notice && (
            <section className="card stack">
              <p>{notice}</p>
              <p className="hint">That recording was not graded and does not count against you.</p>
            </section>
          )}

          {ready.map((held) => (
            <section className="card stack notice-card" key={held.takeId}>
              <p className="eyebrow">Feedback ready</p>
              <p>Your full feedback for the rep on {shortDate(held.date)} is ready.</p>
              <button className="btn primary" onClick={() => onOpenTake(held.takeId)}>
                See it
              </button>
            </section>
          ))}
          {waiting.length > 0 && (
            <p className="hint">
              Feedback on what you said in {waiting.length === 1 ? "your last rep" : `${waiting.length} reps`} is on its way. Your streak
              already counts.
            </p>
          )}

          {today && (
            <section className="card stack" data-tour="today">
              <div className="split">
                <p className="eyebrow">{path.today.repDone ? "Done for today" : path.today.courseComplete ? "Today's practice" : "Today's rep"}</p>
                <Countdown done={path.today.repDone} />
              </div>
              <div>
                <p className="rep-title">{today.lesson.name}</p>
                <p className="prompt">{today.lesson.prompt}</p>
              </div>
              <div className="row">
                <span className="tag">{today.unit.skill}</span>
                <span className="tag">90 seconds</span>
              </div>
              <button className="btn primary" onClick={() => onStartRep(today.lesson.id)}>
                {path.today.repDone ? "Try it again" : "Start today's rep →"}
              </button>
              {path.today.repDone && (
                <p className="hint">
                  Nice work, {user.name}. {path.today.courseComplete ? "You have finished every rep in this course." : "Your next rep unlocks tomorrow."}
                </p>
              )}
            </section>
          )}
        </div>

        <div className="col">
          <section className="stats">
            <Stat value={path.progress.streak} label="day streak" />
            <Stat value={path.progress.xp} label="XP" />
            <Stat value={path.progress.freezesRemaining} label="freezes" />
          </section>
          {last && (
            <section className="card stack">
              <div className="split">
                <p className="eyebrow">Last answer</p>
                <span className="hint">{shortDate(last.take.date)}</span>
              </div>
              <p className="strong">{last.lesson.name}</p>
              <div className="chips">
                <BandChip label="Content" band={last.take.contentBand} missing="no grade yet" />
                <BandChip label="Structure" band={last.take.structureBand} missing="no grade yet" />
                <BandChip label="Delivery" band={last.take.deliveryBand} missing="not measured" />
              </div>
              <Player key={last.take.id} takeId={last.take.id} durationSec={last.take.durationSec} hasAudio={last.take.hasAudio} log={{ source: "today" }} />
              <button className="link left" onClick={() => onOpenTake(last.take.id)}>
                See the full feedback ›
              </button>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
