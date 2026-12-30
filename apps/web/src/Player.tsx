import { useEffect, useRef, useState } from "react";
import { formatClock } from "@kairos/shared";
import { api, errorMessage } from "./api";

/** Only one answer plays at a time. */
let playing: HTMLAudioElement | null = null;

interface Props {
  takeId: number;
  /** From the server: a browser recording does not say how long it is. */
  durationSec: number;
  hasAudio: boolean;
  /**
   * What the "replay" event says. The comparison screen sends only its unit; every other place names
   * itself in `source`, which keeps the pilot's replay number meaning the same as before.
   */
  log: { unitId: number } | { source: "result" | "history" | "practice" | "today" };
  /** Start at once: the user already pressed "Listen". */
  autoPlay?: boolean;
}

/** Plays one answer. The audio is fetched on the first press, not before. */
export function Player({ takeId, durationSec, hasAudio, log, autoPlay = false }: Props) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const loading = useRef(false);
  const alive = useRef(true);
  const logged = useRef(false);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused">("idle");
  const [at, setAt] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const el = audio.current;
      audio.current = null;
      if (!el) return;
      el.pause();
      if (playing === el) playing = null;
      URL.revokeObjectURL(el.src);
    };
  }, [takeId]);

  async function load(): Promise<HTMLAudioElement | null> {
    if (audio.current) return audio.current;
    setState("loading");
    const blob = await api.takeAudio(takeId);
    if (!alive.current) return null;
    const el = new Audio(URL.createObjectURL(blob));
    el.addEventListener("timeupdate", () => setAt(el.currentTime));
    el.addEventListener("pause", () => setState("paused"));
    el.addEventListener("playing", () => setState("playing"));
    el.addEventListener("ended", () => {
      el.currentTime = 0;
      setAt(0);
      setState("paused");
    });
    audio.current = el;
    return el;
  }

  async function toggle() {
    if (state === "playing") return audio.current?.pause();
    if (loading.current) return;
    loading.current = true;
    setError(null);
    try {
      const el = await load();
      if (!el) return;
      if (playing && playing !== el) playing.pause();
      playing = el;
      await el.play();
      if (!logged.current) {
        logged.current = true;
        void api.logEvent("replay", { ...log, takeId });
      }
    } catch (err) {
      if (!alive.current) return;
      setState("paused");
      // Some phones want a second press once the sound has arrived; that is not an error.
      const again = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "AbortError");
      if (!again) setError(err instanceof DOMException ? "This browser cannot play the recording." : errorMessage(err));
    } finally {
      loading.current = false;
    }
  }

  const start = useRef(toggle);
  start.current = toggle;
  useEffect(() => {
    if (autoPlay) void start.current();
  }, [autoPlay]);

  if (!hasAudio) return <p className="hint">The audio was deleted after 30 days. Your results are kept.</p>;
  const share = durationSec > 0 ? Math.min(1, at / durationSec) : 0;
  return (
    <div>
      <div className="player">
        <button className="play" onClick={() => void toggle()} disabled={state === "loading"} aria-label={state === "playing" ? "Pause" : "Play your answer"}>
          <svg viewBox="0 0 24 24" aria-hidden>
            {state === "playing" ? <path d="M7 5h4v14H7zM13 5h4v14h-4z" /> : <path d="M8 4.5l12 7.5-12 7.5z" />}
          </svg>
        </button>
        <div className="track">
          <i style={{ width: `${share * 100}%` }} />
        </div>
        <span className="hint clock">
          {state === "loading" ? "Loading…" : durationSec > 0 ? `${formatClock(at)} / ${formatClock(durationSec)}` : formatClock(at)}
        </span>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
