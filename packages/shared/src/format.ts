import type { PathView, TakeView } from "./types";

/** "1:05" from seconds. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The three delivery facts shown under the delivery band. Plain numbers, never a score. */
export function deliveryFacts(take: Pick<TakeView, "wpm" | "fillers" | "pauses">): string[] {
  return [
    `${Math.round(take.wpm)} words a minute`,
    `${take.fillers} filler ${take.fillers === 1 ? "word" : "words"}`,
    `${take.pauses} long ${take.pauses === 1 ? "pause" : "pauses"}`,
  ];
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
