import { useEffect, useRef, useState } from "react";
import { deliveryFacts, type PathView, type ReplayView, type TakeView } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { BandChip } from "./Home";

function TakeCard({ title, take, unitId }: { title: string; take: TakeView; unitId: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logged = useRef(false);

  // The audio needs the auth header, so it is fetched as a blob instead of using a plain src URL.
  useEffect(() => {
    if (!take.hasAudio) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    api
      .takeAudio(take.id)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err) => setError(errorMessage(err)));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [take.id, take.hasAudio]);

  function onPlay() {
    if (logged.current) return;
    logged.current = true;
    void api.logEvent("replay", { unitId, takeId: take.id });
  }

  return (
    <section className="card stack">
      <p className="eyebrow">
        {title} · {new Date(take.createdAt).toLocaleDateString()}
      </p>
      {take.hasAudio ? (
        url ? (
          <audio controls src={url} onPlay={onPlay} />
        ) : (
          <p className="muted">{error ?? "Loading audio…"}</p>
        )
      ) : (
        <p className="muted">The audio was deleted after 30 days. Your results are kept.</p>
      )}
      <div className="bands">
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
