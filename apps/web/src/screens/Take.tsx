import { useEffect, useState } from "react";
import { DELETE_TAKE_TEXT, DELETE_TAKE_TITLE, findLesson, type PathView, type TakeView, watchTake } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { markHeldTakeSeen } from "../unsent";
import { FairnessQuestion, TakeResult } from "./TakeResult";

/** One past rep: opened from History, from "Feedback ready" or after sending a saved recording. */
export function TakeScreen({ takeId, path, onBack }: { takeId: number; path: PathView; onBack: () => void }) {
  const [take, setTake] = useState<(TakeView & { askSurvey: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    if (!window.confirm(`${DELETE_TAKE_TITLE}\n\n${DELETE_TAKE_TEXT}`)) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteTake(takeId);
      onBack();
    } catch (err) {
      setError(errorMessage(err));
      setDeleting(false);
    }
  }

  // Keeps looking while the grade is on its way, so it appears here by itself.
  useEffect(
    () =>
      watchTake({
        read: () => api.take(takeId),
        onTake: (found) => {
          setTake(found);
          setError(null);
          if (found.status === "graded") markHeldTakeSeen(found.id);
        },
        onError: (err) => setError(errorMessage(err)),
      }),
    [takeId],
  );

  const lesson = take && findLesson(path, take.lessonId)?.lesson;
  return (
    <main className="page">
      <header className="topbar">
        <button className="link" onClick={onBack}>
          ← Back
        </button>
        <span className="eyebrow">{take ? new Date(`${take.date}T12:00:00`).toDateString() : "Your rep"}</span>
      </header>
      {error && <p className="error">{error}</p>}
      {!take && !error && <p className="muted center">Loading…</p>}
      {lesson && (
        <div>
          <p className="rep-title">{lesson.name}</p>
          <p className="prompt">{lesson.prompt}</p>
        </div>
      )}
      {take && <TakeResult take={take} source="history" />}
      {take?.askSurvey && <FairnessQuestion takeId={take.id} />}
      <button className="btn primary" onClick={onBack}>
        Done
      </button>
      {take && (
        <button className="btn danger" disabled={deleting} onClick={() => void remove()}>
          {deleting ? "Deleting…" : "Delete this recording"}
        </button>
      )}
    </main>
  );
}
