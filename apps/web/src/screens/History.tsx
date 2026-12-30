import { useEffect, useState } from "react";
import { findLesson, missingBand, shortDate, type HistoryPage, type PathView } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { Player } from "../Player";
import { BandChip } from "../ui";

/** Past answers, newest first. Opening one shows it in full, with the button to delete it. */
interface Props {
  path: PathView;
  onOpenTake: (takeId: number) => void;
  onReplay: (unitId: number) => void;
}

export function HistoryScreen({ path, onOpenTake, onReplay }: Props) {
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.history().then(setPage, (err) => setError(errorMessage(err)));
  }, []);

  async function loadOlder() {
    if (!page?.nextBefore) return;
    setBusy(true);
    setError(null);
    try {
      const older = await api.history(page.nextBefore);
      setPage({ takes: [...page.takes, ...older.takes], nextBefore: older.nextBefore });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // The newest answer of each unit offers the comparison with the first one.
  const compare = new Map<number, number>();
  for (const take of page?.takes ?? []) {
    const unit = findLesson(path, take.lessonId)?.unit;
    if (unit && unit.gradedTakes >= 2 && ![...compare.values()].includes(unit.id)) compare.set(take.id, unit.id);
  }

  return (
    <>
      <div data-tour="history">
        <p className="eyebrow">History</p>
        <h1>Past answers.</h1>
      </div>
      {!page && !error && <p className="muted">Loading…</p>}
      {page?.takes.length === 0 && (
        <section className="card stack">
          <p className="eyebrow">Nothing here yet</p>
          <p className="muted">Do today&apos;s rep to start your history.</p>
        </section>
      )}
      {page && page.takes.length > 0 && <div className="grid">{page.takes.map((take) => (
        <section className="card stack" key={take.id}>
          <div className="split">
            <p className="eyebrow">{take.unitSkill}</p>
            <span className="hint">{shortDate(take.date)}</span>
          </div>
          <div>
            <p className="strong">{take.name}</p>
            <p className="hint">{take.prompt}</p>
          </div>
          <div className="chips">
            <BandChip label="Content" band={take.contentBand} missing={missingBand(take.status)} />
            <BandChip label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
            <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
          </div>
          <Player takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ source: "history" }} />
          <div className="split wrap">
            <button className="link" onClick={() => onOpenTake(take.id)}>
              See the full feedback ›
            </button>
            {compare.has(take.id) && (
              <button className="link" onClick={() => onReplay(compare.get(take.id)!)}>
                Compare with your first ›
              </button>
            )}
          </div>
        </section>
      ))}</div>}
      {error && <p className="error">{error}</p>}
      {page?.nextBefore && (
        <button className="btn" disabled={busy} onClick={() => void loadOlder()}>
          {busy ? "Loading…" : "Show older answers"}
        </button>
      )}
    </>
  );
}
