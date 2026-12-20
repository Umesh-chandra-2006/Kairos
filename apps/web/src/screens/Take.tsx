import { useEffect, useState } from "react";
import type { TakeView } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { markHeldTakeSeen } from "../unsent";
import { TakeResult } from "./TakeResult";

/** One past rep: opened from "Feedback ready" or after sending a saved recording. */
export function TakeScreen({ takeId, onBack }: { takeId: number; onBack: () => void }) {
  const [take, setTake] = useState<TakeView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .take(takeId)
      .then((found) => {
        if (!live) return;
        setTake(found);
        if (found.status === "graded") markHeldTakeSeen(found.id);
      })
      .catch((err) => live && setError(errorMessage(err)));
    return () => {
      live = false;
    };
  }, [takeId]);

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
      {take && <TakeResult take={take} />}
      <button className="btn primary" onClick={onBack}>
        Done
      </button>
    </main>
  );
}
