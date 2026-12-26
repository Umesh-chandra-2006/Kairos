import { describe, expect, it } from "vitest";
import { addDaysStr, daysBetween, localDateStr, mondayOf } from "../lib/dates";
import { advanceStreak, visibleStreak, type StreakState, streakFromDates } from "./streak";

// 2026-10-05 is a Monday.
const MON = "2026-10-05";
const fresh: StreakState = { streak: 0, longestStreak: 0, freezesRemaining: 1, lastActiveDate: null, lastFreezeRefill: null };

describe("dates", () => {
  it("gives the local calendar date for a timezone", () => {
    const instant = new Date("2026-10-05T19:30:00Z"); // 01:00 on the 6th in IST
    expect(localDateStr("Asia/Kolkata", instant)).toBe("2026-10-06");
    expect(localDateStr("UTC", instant)).toBe("2026-10-05");
    expect(localDateStr("Not/AZone", instant)).toBe("2026-10-05");
  });

  it("adds days, diffs days and finds Monday", () => {
    expect(addDaysStr("2026-10-31", 1)).toBe("2026-11-01");
    expect(daysBetween("2026-10-01", "2026-10-08")).toBe(7);
    expect(mondayOf("2026-10-11")).toBe(MON); // Sunday
    expect(mondayOf(MON)).toBe(MON);
  });
});

describe("advanceStreak", () => {
  it("starts at 1 on the first rep", () => {
    const s = advanceStreak(fresh, MON);
    expect(s).toMatchObject({ streak: 1, longestStreak: 1, lastActiveDate: MON });
  });

  it("adds one on consecutive days and counts a day once", () => {
    let s = advanceStreak(fresh, MON);
    s = advanceStreak(s, addDaysStr(MON, 1));
    s = advanceStreak(s, addDaysStr(MON, 1));
    expect(s.streak).toBe(2);
  });

  it("uses the weekly freeze when exactly one day is missed", () => {
    let s = advanceStreak(fresh, MON);
    s = advanceStreak(s, addDaysStr(MON, 2));
    expect(s).toMatchObject({ streak: 2, freezesRemaining: 0 });
  });

  it("resets when a second day is missed in the same week", () => {
    let s = advanceStreak(fresh, MON);
    s = advanceStreak(s, addDaysStr(MON, 2)); // freeze used
    s = advanceStreak(s, addDaysStr(MON, 4)); // missed again, no freeze
    expect(s).toMatchObject({ streak: 1, longestStreak: 2, freezesRemaining: 0 });
  });

  it("resets after a gap of two or more missed days", () => {
    let s = advanceStreak(fresh, MON);
    s = advanceStreak(s, addDaysStr(MON, 3));
    expect(s).toMatchObject({ streak: 1, freezesRemaining: 1 });
  });

  it("refills the freeze to 1 at the start of each week, never above 1", () => {
    let s = advanceStreak(fresh, MON);
    s = advanceStreak(s, addDaysStr(MON, 2)); // Wed, freeze used
    s = advanceStreak(s, addDaysStr(MON, 3));
    s = advanceStreak(s, addDaysStr(MON, 4));
    s = advanceStreak(s, addDaysStr(MON, 5));
    s = advanceStreak(s, addDaysStr(MON, 6));
    expect(s.freezesRemaining).toBe(0);
    s = advanceStreak(s, addDaysStr(MON, 7)); // next Monday
    expect(s).toMatchObject({ streak: 7, freezesRemaining: 1, lastFreezeRefill: addDaysStr(MON, 7) });
  });

  it("keeps the longest streak after a reset", () => {
    let s = advanceStreak(fresh, MON);
    s = advanceStreak(s, addDaysStr(MON, 1));
    s = advanceStreak(s, addDaysStr(MON, 2));
    s = advanceStreak(s, addDaysStr(MON, 10));
    expect(s).toMatchObject({ streak: 1, longestStreak: 3 });
  });
});

describe("visibleStreak", () => {
  const active: StreakState = { streak: 5, longestStreak: 5, freezesRemaining: 1, lastActiveDate: MON, lastFreezeRefill: MON };

  it("shows the streak today and the day after the last rep", () => {
    expect(visibleStreak(active, MON).streak).toBe(5);
    expect(visibleStreak(active, addDaysStr(MON, 1)).streak).toBe(5);
  });

  it("still shows it two days later only if a freeze can save it", () => {
    expect(visibleStreak(active, addDaysStr(MON, 2)).streak).toBe(5);
    expect(visibleStreak({ ...active, freezesRemaining: 0 }, addDaysStr(MON, 2)).streak).toBe(0);
  });

  it("shows 0 once the streak is lost", () => {
    expect(visibleStreak(active, addDaysStr(MON, 3)).streak).toBe(0);
  });
});

describe("streakFromDates", () => {
  it("does not depend on the order reps arrive in, and counts a day once", () => {
    expect(streakFromDates(["2026-10-07", "2026-10-05", "2026-10-06", "2026-10-06"])).toMatchObject({ streak: 3, longestStreak: 3, lastActiveDate: "2026-10-07" });
    expect(streakFromDates([])).toMatchObject({ streak: 0, lastActiveDate: null, freezesRemaining: 1 });
  });

  it("keeps the longest streak across a gap", () => {
    expect(streakFromDates(["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-20"])).toMatchObject({ streak: 1, longestStreak: 3 });
  });
});
