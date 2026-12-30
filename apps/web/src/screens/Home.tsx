import { useCallback, useEffect, useRef, useState } from "react";
import {
  BAND_LABELS,
  checkWaiting,
  findLesson,
  type Band,
  type PathLesson,
  type PathView,
  type PublicUser,
  type SubmitTakeResult,
  type Waiting,
} from "@kairos/shared";
import { api, errorMessage } from "../api";
import { loadUnsent, removeUnsent, seenHeldTakes, type UnsentRecording } from "../unsent";

interface Props {
  user: PublicUser;
  path: PathView;
  onStartRep: (lessonId: number) => void;
  onReplay: (unitId: number) => void;
  onHistory: () => void;
  onSettings: () => void;
  onOpenTake: (takeId: number) => void;
  onReload: () => Promise<void>;
}

/** A band, or `missing` when there is none (yet). */
export function BandChip({ label, band, missing = "on its way" }: { label: string; band: Band | null; missing?: string }) {
  return (
    <span className={`chip band-${band ?? "pending"}`}>
      {label}: {band ? BAND_LABELS[band] : missing}
    </span>
  );
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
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
    <section className="card stack today-card">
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

function LessonRow({ lesson, isToday, onStart }: { lesson: PathLesson; isToday: boolean; onStart: () => void }) {
  const locked = lesson.status === "locked";
  return (
    <li className={`lesson ${lesson.status} ${isToday ? "today" : ""}`}>
      <div className="lesson-main">
        <span className="lesson-mark" aria-hidden>
          {lesson.status === "done" ? "✓" : locked ? "🔒" : "●"}
        </span>
        <span className="lesson-text">{locked ? `Rep ${lesson.order}` : lesson.prompt}</span>
      </div>
      {lesson.latest && (
        <div className="chips">
          <BandChip label="Content" band={lesson.latest.contentBand} />
          <BandChip label="Structure" band={lesson.latest.structureBand} />
          <BandChip label="Delivery" band={lesson.latest.deliveryBand} missing="not measured" />
        </div>
      )}
      {!locked && (
        <button className="btn small" onClick={onStart}>
          {lesson.status === "done" ? "Try again" : "Start"}
        </button>
      )}
    </li>
  );
}

export function HomeScreen({ user, path, onStartRep, onReplay, onHistory, onSettings, onOpenTake, onReload }: Props) {
  const today = path.today.lessonId ? findLesson(path, path.today.lessonId) : null;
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
    <main className="page">
      <header className="topbar">
        <h1 className="brand small">Kairos</h1>
        <div>
          <button className="link" onClick={onHistory}>
            History
          </button>{" "}
          <button className="link" onClick={onSettings}>
            Settings
          </button>
        </div>
      </header>

      <section className="stats">
        <div className="stat">
          <strong>{path.progress.streak}</strong>
          <span>day streak</span>
        </div>
        <div className="stat">
          <strong>{path.progress.xp}</strong>
          <span>XP</span>
        </div>
        <div className="stat">
          <strong>{path.progress.freezesRemaining}</strong>
          <span>streak freeze</span>
        </div>
      </section>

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
        <section className="card stack today-card">
          <p className="eyebrow">
            {path.today.repDone ? "Done for today" : path.today.courseComplete ? "Today's practice" : "Today's rep"} · {today.unit.skill}
          </p>
          <p className="prompt">{today.lesson.prompt}</p>
          <button className="btn primary" onClick={() => onStartRep(today.lesson.id)}>
            {path.today.repDone ? "Try it again" : "Start today's rep"}
          </button>
          {path.today.repDone && (
            <p className="hint">
              Nice work, {user.name}. {path.today.courseComplete ? "You have finished every rep in this course." : "Your next rep unlocks tomorrow."}
            </p>
          )}
        </section>
      )}

      <h2 className="section-title">{path.course.title}</h2>
      {path.units.map((unit) => (
        <section className="card stack" key={unit.id}>
          <div className="unit-head">
            <div>
              <p className="eyebrow">Unit {unit.order}</p>
              <h3>{unit.skill}</h3>
            </div>
            {unit.gradedTakes >= 2 && (
              <button className="btn small" onClick={() => onReplay(unit.id)}>
                Hear your progress
              </button>
            )}
          </div>
          <p className="tip">Tip: {unit.tip}</p>
          <ul className="lessons">
            {unit.lessons.map((lesson) => (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                isToday={lesson.id === path.today.lessonId}
                onStart={() => onStartRep(lesson.id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
