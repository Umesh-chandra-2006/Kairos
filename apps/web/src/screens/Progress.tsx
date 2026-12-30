import { useEffect, useState } from "react";
import type { PathView, ProgressOverview } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { Heatmap, SkillRadar } from "../charts";
import { Stat } from "../ui";

export function ProgressScreen({ path }: { path: PathView }) {
  const [data, setData] = useState<ProgressOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setError(null);
    api.progress().then(setData, (err) => setError(errorMessage(err)));
  }, [tries]);
  const { streak, longestStreak } = path.progress;

  return (
    <>
      <div>
        <p className="eyebrow">Consistency</p>
        <h1>{streak > 0 ? `You're on a ${streak}-day streak.` : "Start a new streak today."}</h1>
      </div>
      <section className="stats">
        <Stat value={streak} label="current streak" />
        <Stat value={longestStreak} label="longest streak" />
        <Stat value={data?.totalReps ?? "–"} label="reps done" />
      </section>
      {error && (
        <section className="card stack">
          <p className="error">{error}</p>
          <button className="btn" onClick={() => setTries(tries + 1)}>
            Try again
          </button>
        </section>
      )}
      <div className="grid" data-tour="progress">
        {!data && !error && <p className="muted">Loading…</p>}
        {data && (
          <>
            <section className="card stack">
              <p className="eyebrow">Skill radar</p>
              <SkillRadar skills={data.skills} />
            </section>
            <section className="card stack">
              <p className="eyebrow">Practice days</p>
              <p className="hint">The last 18 weeks. Gold is a day you did a rep.</p>
              <Heatmap activeDates={data.activeDates} today={data.today} />
            </section>
          </>
        )}
      </div>
    </>
  );
}
