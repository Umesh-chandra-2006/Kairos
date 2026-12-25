import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  findLesson,
  formatClock,
  MAX_TAKE_SECONDS,
  newClientKey,
  PREP_SECONDS,
  type PathView,
  type SubmitTakeResult,
  type SurveyAnswer,
} from "@kairos/shared";
import { api, errorMessage } from "../api";
import { measureNoiseDb, NOISE_LIMIT_DB, openMicrophone, recordingSupported, startRecording, type ActiveRecording } from "../recorder";
import { clearUnsent, saveUnsent } from "../unsent";
import { TakeResult } from "./TakeResult";

type Phase =
  | { name: "prep" }
  | { name: "checking" }
  | { name: "noisy" }
  | { name: "recording" }
  | { name: "grading" }
  | { name: "result"; result: Exclude<SubmitTakeResult, { status: "retry" }> }
  | { name: "retry"; message: string }
  | { name: "error"; message: string; canResubmit: boolean };

/** A finished recording and the id it is sent with, so sending it again never counts twice. */
interface Recording {
  audio: Blob;
  clientKey: string;
}

/**
 * No connection, a busy server or a short rate limit: the same recording can be sent again later.
 * The daily maximum and a deleted lesson are final, so those recordings are not kept.
 */
function canSendLater(err: unknown): boolean {
  return err instanceof ApiError && err.retryable;
}

export function RepScreen({ userId, path, lessonId, onExit }: { userId: number; path: PathView; lessonId: number; onExit: () => void }) {
  const found = findLesson(path, lessonId);
  const [phase, setPhase] = useState<Phase>({ name: "prep" });
  const [prepLeft, setPrepLeft] = useState(PREP_SECONDS);
  const [elapsed, setElapsed] = useState(0);
  const [surveyDone, setSurveyDone] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingRef = useRef<ActiveRecording | null>(null);
  const lastRecordingRef = useRef<Recording | null>(null);

  // Prep countdown: recording starts by itself when it reaches zero.
  useEffect(() => {
    if (phase.name !== "prep") return;
    if (prepLeft <= 0) {
      void beginCheck();
      return;
    }
    const timer = setTimeout(() => setPrepLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.name, prepLeft]);

  // Visible recording timer.
  useEffect(() => {
    if (phase.name !== "recording") return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.min((Date.now() - started) / 1000, MAX_TAKE_SECONDS)), 200);
    return () => clearInterval(timer);
  }, [phase.name]);

  // Release the microphone if the user leaves mid-way.
  useEffect(
    () => () => {
      recordingRef.current?.cancel();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  function releaseStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function beginCheck() {
    if (!recordingSupported()) {
      setPhase({ name: "error", message: "This browser cannot record audio. Try Chrome, or use the mobile app.", canResubmit: false });
      return;
    }
    // "Check again" must not leave the first microphone stream running.
    releaseStream();
    setPhase({ name: "checking" });
    try {
      const stream = await openMicrophone();
      streamRef.current = stream;
      const level = await measureNoiseDb(stream);
      // NaN: the browser would not let the page listen; skip the check (the server still checks the audio).
      if (!Number.isNaN(level) && level > NOISE_LIMIT_DB) {
        setPhase({ name: "noisy" });
        return;
      }
      beginRecording();
    } catch {
      releaseStream();
      setPhase({
        name: "error",
        message: "Kairos needs your microphone. Allow microphone access in your browser and try again.",
        canResubmit: false,
      });
    }
  }

  function beginRecording() {
    const stream = streamRef.current;
    if (!stream) return;
    setElapsed(0);
    recordingRef.current = startRecording(stream, (audio) => void submit({ audio, clientKey: newClientKey() }));
    setPhase({ name: "recording" });
  }

  async function stopAndSubmit() {
    const recording = recordingRef.current;
    if (!recording) return;
    await submit({ audio: await recording.stop(), clientKey: newClientKey() });
  }

  async function submit(recording: Recording) {
    recordingRef.current = null;
    streamRef.current = null;
    lastRecordingRef.current = recording;
    setPhase({ name: "grading" });
    try {
      const result = await api.submitTake(lessonId, recording.audio, recording.clientKey);
      lastRecordingRef.current = null;
      void clearUnsent();
      if (result.status === "retry") {
        setPhase({ name: "retry", message: result.message });
      } else {
        setSurveyDone(false);
        setPhase({ name: "result", result });
      }
    } catch (err) {
      const later = canSendLater(err);
      if (later) {
        await saveUnsent({ userId, lessonId, clientKey: recording.clientKey, audio: recording.audio, savedAt: Date.now() });
      }
      setPhase({
        name: "error",
        message: later
          ? `${errorMessage(err)} Your recording is saved on this device: send it again in a few minutes, here or from the home screen.`
          : errorMessage(err),
        canResubmit: later,
      });
    }
  }

  function restart() {
    recordingRef.current?.cancel();
    recordingRef.current = null;
    releaseStream();
    lastRecordingRef.current = null;
    setPrepLeft(PREP_SECONDS);
    setPhase({ name: "prep" });
  }

  async function answerSurvey(takeId: number, answer: SurveyAnswer) {
    setSurveyDone(true);
    await api.answerSurvey(takeId, answer).catch(() => undefined);
  }

  if (!found) {
    return (
      <main className="page center">
        <p className="error">This rep was not found.</p>
        <button className="btn" onClick={onExit}>
          Back
        </button>
      </main>
    );
  }
  const { unit, lesson } = found;

  return (
    <main className="page">
      <header className="topbar">
        <button
          className="link"
          onClick={() => {
            recordingRef.current?.cancel();
            releaseStream();
            onExit();
          }}
        >
          ← Back
        </button>
        <span className="eyebrow">{unit.skill}</span>
      </header>

      <section className="card stack">
        <p className="prompt">{lesson.prompt}</p>
        <p className="hint">Answer in English. You have up to 90 seconds.</p>
      </section>

      {phase.name === "prep" && (
        <section className="card stack center">
          <p className="tip">Tip: {unit.tip}</p>
          <p className="timer">{prepLeft}</p>
          <p className="muted">seconds to think. Recording starts after this.</p>
          <button className="btn primary" onClick={() => void beginCheck()}>
            I'm ready, start recording
          </button>
        </section>
      )}

      {phase.name === "checking" && (
        <section className="card stack center">
          <p className="timer small">Checking for noise…</p>
          <p className="muted">Stay quiet for a moment.</p>
        </section>
      )}

      {phase.name === "noisy" && (
        <section className="card stack center">
          <h2>It is noisy here</h2>
          <p>Background noise makes grading unfair. Move somewhere quieter, or hold the microphone closer.</p>
          <button className="btn primary" onClick={() => void beginCheck()}>
            Check again
          </button>
          <button className="link" onClick={beginRecording}>
            Record anyway
          </button>
        </section>
      )}

      {phase.name === "recording" && (
        <section className="card stack center">
          <p className="recording-dot">● Recording</p>
          <p className="timer" aria-live="off">
            {formatClock(elapsed)} <span className="muted">/ {formatClock(MAX_TAKE_SECONDS)}</span>
          </p>
          <progress max={MAX_TAKE_SECONDS} value={elapsed} />
          <p className="muted">Recording stops by itself at 1:30.</p>
          <button className="btn primary" onClick={() => void stopAndSubmit()}>
            Stop and get my grade
          </button>
          <button className="link" onClick={restart}>
            Start over
          </button>
        </section>
      )}

      {phase.name === "grading" && (
        <section className="card stack center">
          <p className="timer small">Grading…</p>
          <p className="muted">This can take a minute or two. Keep this page open.</p>
        </section>
      )}

      {phase.name === "retry" && (
        <section className="card stack center">
          <h2>Let's try that again</h2>
          <p>{phase.message}</p>
          <p className="hint">This attempt was not graded and does not count against you.</p>
          <button className="btn primary" onClick={restart}>
            Record again
          </button>
        </section>
      )}

      {phase.name === "error" && (
        <section className="card stack center">
          <p className="error">{phase.message}</p>
          {phase.canResubmit && lastRecordingRef.current && (
            <button className="btn primary" onClick={() => void submit(lastRecordingRef.current!)}>
              Send my recording again
            </button>
          )}
          <button className="btn" onClick={restart}>
            Record again
          </button>
        </section>
      )}

      {phase.name === "result" && (
        <>
          <TakeResult
            take={phase.result.take}
            footer={
              <p className="xp">
                +{phase.result.xpAwarded} XP · {phase.result.progress.streak} day streak
              </p>
            }
          />

          {phase.result.askSurvey && !surveyDone && (
            <section className="card stack">
              <p>
                <strong>One question:</strong> the grade felt fair.
              </p>
              <div className="choice-row">
                {(["agree", "neutral", "disagree"] as const).map((answer) => (
                  <button key={answer} className="btn" onClick={() => void answerSurvey(phase.result.take.id, answer)}>
                    {answer === "agree" ? "Agree" : answer === "neutral" ? "Not sure" : "Disagree"}
                  </button>
                ))}
              </div>
            </section>
          )}
          {phase.result.askSurvey && surveyDone && <p className="hint center">Thanks, that helps us fix the grader.</p>}

          <button className="btn" onClick={restart}>
            Try this one again
          </button>
          <button className="btn primary" onClick={onExit}>
            Done
          </button>
        </>
      )}
    </main>
  );
}
