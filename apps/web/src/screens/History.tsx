import { useEffect, useState } from "react";
import { missingBand, type HistoryPage } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { Player } from "../Player";
import { BandChip, shortDate } from "../ui";

/** Past answers, newest first. Opening one shows it in full, with the button to delete it. */
export function HistoryScreen({ onOpenTake }: { onOpenTake: (takeId: number) => void }) {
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

  return (
    <>
      <div data-tour="history">
        <p className="eyebrow">History</p>
        <h1>Past answers</h1>
      </div>
      {!page && !error && <p className="muted">Loading…</p>}
      {page?.takes.length === 0 && <p className="muted">Do today&apos;s rep to start your history.</p>}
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
          <button className="link left" onClick={() => onOpenTake(take.id)}>
            See the full feedback ›
          </button>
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
