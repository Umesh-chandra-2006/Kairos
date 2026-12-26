/** Coming back within this time is the same visit, not another app open. */
export const SAME_VISIT_MS = 30 * 60_000;

/**
 * Decides whether an app start or return counts as an app open. The phone reports "active" after
 * every permission question, notification or glance at another app, often twice in a second, which
 * made one visit look like several.
 */
export function createOpenCounter(gapMs = SAME_VISIT_MS): (userId: number, now?: number) => boolean {
  let last: { userId: number; at: number } | null = null;
  return (userId, now = Date.now()) => {
    if (last && last.userId === userId && now >= last.at && now - last.at < gapMs) return false;
    last = { userId, at: now };
    return true;
  };
}
