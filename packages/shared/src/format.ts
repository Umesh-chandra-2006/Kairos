import { CONSENT_VERSION, type PathView, type PublicUser, type TakeView } from "./types";

/** Onboarding is not finished, or what happens to recordings changed since the user agreed to it. */
export function needsSetup(user: Pick<PublicUser, "onboarded" | "consentVersion">): boolean {
  return !user.onboarded || user.consentVersion < CONSENT_VERSION;
}

/** "1:05" from seconds. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const UNGRADED_TEXT =
  "Kairos could not grade what you said this time (content and structure). That is our fault, not yours: your streak and XP count.";

export const GRADE_SOON_TEXT =
  "Feedback on content and structure usually takes 1 to 2 minutes. You can leave: it will be here and on the home screen when you come back. Your streak and XP are already counted.";

export const GRADE_LATER_TEXT =
  "Feedback on content and structure is taking longer than usual. It will come by itself; you will see it on the home screen. Your streak and XP are already counted.";

export const RECORDING_WAITS_TEXT =
  "Kairos could not turn your recording into text just now, so all your feedback comes later. You will see it on the home screen. Your streak and XP are already counted.";

export const TRANSCRIPT_NOTE = "This is the text Kairos graded. A computer wrote it down, so a word or a name can be wrong.";

/** Tapping a rep that is not open yet. */
export const LOCKED_REP_TEXT = "This rep isn't available yet. One new rep unlocks each day, so keep going and you'll reach it.";

export const WORDLESS_TITLE = "Some of it was not words.";

export function wordlessText(sound: NonNullable<TakeView["wordless"]>): string {
  return `Kairos heard about ${sound.seconds} seconds of humming or another sound without words, from ${formatClock(sound.atSec)}. Delivery cannot be Strong with this in it.`;
}

/** What to show where a band is missing. */
export function missingBand(status: TakeView["status"]): string {
  return status === "ungraded" ? "not graded" : "on its way";
}

/** The three delivery facts shown under the delivery band. Plain numbers, never a score. */
export function deliveryFacts(take: Pick<TakeView, "wpm" | "fillers" | "pauses">): string[] {
  return [
    take.wpm === null ? "pace not measured" : `${Math.round(take.wpm)} words a minute`,
    `${take.fillers} filler ${take.fillers === 1 ? "word" : "words"}`,
    take.pauses === null ? "pauses not measured" : `${take.pauses} long ${take.pauses === 1 ? "pause" : "pauses"}`,
  ];
}

/** "Anurag University, Arcanis" as a list: split at commas and new lines, repeats dropped. */
export function parseNames(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,\n]/)
    .map((name) => name.trim().replace(/\s+/g, " "))
    .filter((name) => name.length >= 2 && !seen.has(name.toLowerCase()) && Boolean(seen.add(name.toLowerCase())));
}

export function findLesson(path: PathView, lessonId: number) {
  for (const unit of path.units) {
    const lesson = unit.lessons.find((l) => l.id === lessonId);
    if (lesson) return { unit, lesson };
  }
  return null;
}

/** Next 7 local dates/times for the daily reminder, skipping today if the rep is done or the time has passed. */
export function nextReminderDates(reminderTime: string, repDoneToday: boolean, now: Date = new Date(), days = 7): Date[] {
  const [h, m] = reminderTime.split(":").map(Number);
  const out: Date[] = [];
  for (let offset = 0; out.length < days; offset++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h ?? 19, m ?? 0, 0, 0);
    if (offset === 0 && (repDoneToday || at.getTime() <= now.getTime())) continue;
    out.push(at);
  }
  return out;
}

/**
 * A fresh id for one recording, sent as the Idempotency-Key so a resent upload
 * (after a timeout or a lost connection) never counts or grades twice.
 */
export function newClientKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  let out = "";
  for (let i = 0; i < 32; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

/** "Tue 29 Dec", the same on every device. */
export function shortDate(date: string): string {
  const [day, month, number] = new Date(`${date}T12:00:00`).toDateString().split(" ");
  return `${day} ${Number(number)} ${month}`;
}
