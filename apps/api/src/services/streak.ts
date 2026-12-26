import { addDaysStr, mondayOf } from "../lib/dates";

/** XP for one graded rep. Flat on purpose: XP rewards showing up, not the grade. */
export const XP_PER_REP = 10;

export interface StreakState {
  streak: number;
  longestStreak: number;
  freezesRemaining: number;
  lastActiveDate: string | null;
  lastFreezeRefill: string | null;
}

/** One freeze per week: topped back up to 1 the first time it is checked each week (Monday start). */
function withWeeklyRefill(state: StreakState, today: string): StreakState {
  const monday = mondayOf(today);
  if (state.lastFreezeRefill === monday) return state;
  return { ...state, freezesRemaining: 1, lastFreezeRefill: monday };
}

/**
 * Advances the streak for a graded rep on `today` (the user's local date).
 * Consecutive days add one. Missing exactly one day uses the weekly freeze
 * and keeps the streak. A longer gap, or a missed day with no freeze, resets to 1.
 * Pure: returns the new state.
 */
export function advanceStreak(state: StreakState, today: string): StreakState {
  const s = withWeeklyRefill(state, today);
  if (s.lastActiveDate === today) return s;

  let streak = 1;
  let freezesRemaining = s.freezesRemaining;
  if (s.lastActiveDate === addDaysStr(today, -1)) {
    streak = s.streak + 1;
  } else if (s.lastActiveDate === addDaysStr(today, -2) && freezesRemaining > 0) {
    streak = s.streak + 1;
    freezesRemaining -= 1;
  }

  return {
    streak,
    longestStreak: Math.max(s.longestStreak, streak),
    freezesRemaining,
    lastActiveDate: today,
    lastFreezeRefill: s.lastFreezeRefill,
  };
}

/**
 * The streak from every local date with a rep, in any order. A rep sent late counts for the day it
 * was spoken, which can lie before the last one, so the whole run is worked out again each time.
 */
export function streakFromDates(dates: Iterable<string>): StreakState {
  let state: StreakState = { streak: 0, longestStreak: 0, freezesRemaining: 1, lastActiveDate: null, lastFreezeRefill: null };
  for (const date of [...new Set(dates)].sort()) state = advanceStreak(state, date);
  return state;
}

/**
 * The streak to show today, before any rep. A streak is still alive if the
 * last rep was today or yesterday, or two days ago with a freeze available.
 * Otherwise it shows 0 even though the stored value has not been reset yet.
 */
export function visibleStreak(state: StreakState, today: string): { streak: number; freezesRemaining: number } {
  const s = withWeeklyRefill(state, today);
  const alive =
    s.lastActiveDate === today ||
    s.lastActiveDate === addDaysStr(today, -1) ||
    (s.lastActiveDate === addDaysStr(today, -2) && s.freezesRemaining > 0);
  return { streak: alive ? s.streak : 0, freezesRemaining: s.freezesRemaining };
}
