import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TOUR_STEPS, type TabName } from "@kairos/shared";

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}
const GAP = 12;

/** Where the part with this data-tour is on screen, followed while the page loads and settles. */
function useTarget(tab: TabName): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    setBox(null);
    window.scrollTo(0, 0);
    let last = "";
    const look = () => {
      const r = document.querySelector(`[data-tour="${tab}"]`)?.getBoundingClientRect();
      const bar = document.querySelector(".nav")?.getBoundingClientRect();
      // On phones the tab bar covers the bottom of the page.
      const floor = bar && bar.top > 0 ? bar.top : window.innerHeight;
      const top = r ? Math.max(4, r.top - 6) : 0;
      const next = r && r.width > 0 ? { top, left: Math.max(4, r.left - 6), width: Math.min(window.innerWidth - 8, r.width + 12), height: Math.max(0, Math.min(floor - 4, r.bottom + 6) - top) } : null;
      const key = JSON.stringify(next);
      if (key !== last) setBox(next);
      last = key;
    };
    look();
    const timer = setInterval(look, 100);
    return () => clearInterval(timer);
  }, [tab]);
  return box;
}

/** Beside the lit part where there is room, otherwise over the bottom of the screen. */
function place(box: Box, w: number, h: number): { top: number; left: number } {
  const x = Math.min(Math.max(GAP, box.left + box.width / 2 - w / 2), window.innerWidth - w - GAP);
  const below = box.top + box.height + GAP;
  if (window.innerHeight - below >= h + GAP) return { top: below, left: x };
  if (box.top >= h + GAP * 2) return { top: box.top - h - GAP, left: x };
  if (window.innerWidth - (box.left + box.width) >= w + GAP * 2) return { top: Math.max(GAP, box.top), left: box.left + box.width + GAP };
  return { top: window.innerHeight - h - GAP, left: x };
}

/** A short walk through the five tabs. Can be left at any step. */
export function Tour({ onTab, onClose }: { onTab: (tab: TabName) => void; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const step = TOUR_STEPS[at]!;
  const box = useTarget(step.tab);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [spot, setSpot] = useState<{ top: number; left: number } | null>(null);
  const open = useRef(onTab);
  open.current = onTab;

  useEffect(() => {
    open.current(step.tab);
    next.current?.focus({ preventScroll: true });
  }, [step.tab]);
  useLayoutEffect(() => {
    if (card.current) setSpot(box ? place(box, card.current.offsetWidth, card.current.offsetHeight) : null);
  }, [box, at]);

  const last = at === TOUR_STEPS.length - 1;
  return (
    <div
      className="tour"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key !== "Tab") return;
        // Focus stays on the card: the page behind it is covered.
        const stops = [...card.current!.querySelectorAll("button")];
        const edge = e.shiftKey ? stops[0] : stops.at(-1);
        if (document.activeElement !== edge) return;
        e.preventDefault();
        (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
      }}
    >
      {box ? <div className="tour-light" style={box} /> : <div className="tour-shade" />}
      <div
        ref={card}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        style={spot ?? { top: "50%", left: "50%", transform: "translate(-50%, -50%)" }}
      >
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-text" className="muted" aria-live="polite">
          {step.text}
        </p>
        <div className="split">
          <span className="hint">
            {at + 1} of {TOUR_STEPS.length}
          </span>
          <div className="row">
            {!last && (
              <button className="link" onClick={onClose}>
                Skip
              </button>
            )}
            {at > 0 && (
              <button className="btn small" onClick={() => setAt(at - 1)}>
                Back
              </button>
            )}
            <button ref={next} className="btn small primary" onClick={() => (last ? onClose() : setAt(at + 1))}>
              {last ? "Finish" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
