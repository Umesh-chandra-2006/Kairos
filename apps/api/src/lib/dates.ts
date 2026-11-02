/** UTC date as YYYY-MM-DD. */
export function dateStr(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The calendar date in the user's timezone, YYYY-MM-DD. Streaks and retention
 * are counted in local days, so a rep at 23:30 IST belongs to that IST day.
 * Falls back to UTC if the timezone name is not valid.
 */
export function localDateStr(timezone: string, date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
      date,
    );
  } catch {
    return dateStr(date);
  }
}

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function addDaysStr(dateStrIn: string, days: number): string {
  const [yRaw, mRaw, dRaw] = dateStrIn.split("-").map(Number);
  const date = new Date(Date.UTC(yRaw ?? 0, (mRaw ?? 1) - 1, dRaw ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The Monday on or before the given date (YYYY-MM-DD). Key for the weekly freeze refill. */
export function mondayOf(dateStrIn: string): string {
  const day = new Date(`${dateStrIn}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDaysStr(dateStrIn, -(day === 0 ? 6 : day - 1));
}
