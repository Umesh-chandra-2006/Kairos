import { useEffect, type ReactNode } from "react";
import { BAND_LABELS, type Band, type TabName } from "@kairos/shared";

/** The same line icons as the phone app. */
const ICONS: Record<TabName | "lock", ReactNode> = {
  today: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 3" />
    </>
  ),
  practice: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </>
  ),
  progress: <path d="M3 17l5-5 4 4 5-6 4 3" />,
  history: (
    <>
      <path d="M12 8v4l3 3" />
      <path d="M3.05 11A9 9 0 1 0 4 7.9" />
      <path d="M3 4v4h4" />
    </>
  ),
  profile: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
};

export function Icon({ name }: { name: TabName | "lock" }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

/** Marks a row that opens another screen. */
export function Chevron() {
  return (
    <svg className="chevron" viewBox="0 0 24 24" aria-hidden>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

/** A band, or `missing` when there is none (yet). */
export function BandChip({ label, band, missing = "on its way" }: { label: string; band: Band | null; missing?: string }) {
  return (
    <span className={`chip band-${band ?? "pending"}`}>
      {label}: {band ? BAND_LABELS[band] : missing}
    </span>
  );
}

/** One line of the result: what was graded, its band in words, and a bar in thirds. */
export function BandBar({ label, band, missing }: { label: string; band: Band | null; missing: string }) {
  return (
    <div className="band-bar">
      <div className="split">
        <strong>{label}</strong>
        <span className={band ? `ink-${band}` : "muted"}>{band ? BAND_LABELS[band] : missing}</span>
      </div>
      <div className="track">{band && <i className={`fill-${band}`} />}</div>
    </div>
  );
}

export function Stat({ value, label, gold }: { value: number | string; label: string; gold?: boolean }) {
  return (
    <div className={`stat ${gold ? "gold" : ""}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

/** The signature of the design: one ring, "a moment being measured". `progress` is 0 to 1. */
export function Ring({ progress, children }: { progress: number; children: ReactNode }) {
  const around = 2 * Math.PI * 80;
  return (
    <div className="moment">
      <svg viewBox="0 0 170 170" aria-hidden>
        <circle cx="85" cy="85" r="80" />
        <circle className="now" cx="85" cy="85" r="80" strokeDasharray={around} strokeDashoffset={around * (1 - Math.max(0, Math.min(1, progress)))} />
      </svg>
      {children}
    </div>
  );
}

/** A short message over the page that goes away by itself. */
export function Toast({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 6_000);
    return () => clearTimeout(timer);
  }, [title, onClose]);
  return (
    <button className="toast" role="status" onClick={onClose}>
      <strong>{title}</strong>
      <span className="hint">{text}</span>
    </button>
  );
}

export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
