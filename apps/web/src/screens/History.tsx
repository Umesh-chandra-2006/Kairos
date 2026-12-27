import { useEffect, useState } from "react";
import { missingBand, type HistoryPage } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { BandChip } from "./Home";

/** Past answers, newest first. Opening one shows it in full, with the button to delete it. */
export function HistoryScreen({ onOpenTake, onBack }: { onOpenTake: (takeId: number) => void; onBack: () => void }) {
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
    <main className="page">
      <header className="topbar">
        <button className="link" onClick={onBack}>
          ← Back
        </button>
        <span className="eyebrow">History</span>
      </header>
      <h1>Past answers</h1>
      {!page && !error && <p className="muted">Loading…</p>}
      {page?.takes.length === 0 && <p className="muted">Do today&apos;s rep to start your history.</p>}
      {page?.takes.map((take) => (
        <section className="card stack" key={take.id}>
          <p className="eyebrow">
            {take.unitSkill} · {new Date(`${take.date}T12:00:00`).toDateString()}
          </p>
          <p>{take.prompt}</p>
          <div className="bands">
            <BandChip label="Content" band={take.contentBand} missing={missingBand(take.status)} />
            <BandChip label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
            <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
          </div>
          <button className="btn small" onClick={() => onOpenTake(take.id)}>
            Open
          </button>
        </section>
      ))}
      {error && <p className="error">{error}</p>}
      {page?.nextBefore && (
        <button className="btn" disabled={busy} onClick={() => void loadOlder()}>
          {busy ? "Loading…" : "Show older answers"}
        </button>
      )}
    </main>
  );
}
