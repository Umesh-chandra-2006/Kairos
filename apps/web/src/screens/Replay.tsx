import { useEffect, useState } from "react";
import { deliveryFacts, type PathView, type ReplayView, type TakeView } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { Player } from "../Player";
import { BandChip } from "../ui";

function TakeCard({ title, take, unitId }: { title: string; take: TakeView; unitId: number }) {
  return (
    <section className="card stack">
      <p className="eyebrow">
        {title} · {new Date(take.createdAt).toLocaleDateString()}
      </p>
      <Player takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ unitId }} />
      <div className="chips">
        <BandChip label="Content" band={take.contentBand} />
        <BandChip label="Structure" band={take.structureBand} />
        <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
      </div>
      <p className="hint">{deliveryFacts(take).join(" · ")}</p>
    </section>
  );
}

export function ReplayScreen({ path, unitId, onBack }: { path: PathView; unitId: number; onBack: () => void }) {
  const unit = path.units.find((u) => u.id === unitId);
  const [replay, setReplay] = useState<ReplayView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.replay(unitId).then(setReplay, (err) => setError(errorMessage(err)));
  }, [unitId]);

  return (
    <main className="page">
      <header className="topbar">
        <button className="link" onClick={onBack}>
          ← Back
        </button>
        <span className="eyebrow">{unit?.skill}</span>
      </header>
      <h1>Hear your progress</h1>
      <p className="lead">Your first take and your latest take on this unit.</p>

      {error && <p className="error">{error}</p>}
      {!replay && !error && <p className="muted">Loading…</p>}
      {replay && !replay.latest && <p className="muted">Record at least two takes in this unit to compare them.</p>}
      {replay?.first && replay.latest && (
        <>
          <TakeCard title="First take" take={replay.first} unitId={unitId} />
          <TakeCard title="Latest take" take={replay.latest} unitId={unitId} />
        </>
      )}
    </main>
  );
}
