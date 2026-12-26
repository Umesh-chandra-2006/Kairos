import { describe, expect, it } from "vitest";
import { createOpenCounter, SAME_VISIT_MS } from "./opens";

describe("createOpenCounter", () => {
  it("counts one visit once, however often the phone says the app is active", () => {
    const counts = createOpenCounter();
    const start = 1_000_000;
    // The 7 events of one real visit on 2026-12-26, in ms from the first.
    expect([0, 300, 60_000, 60_200, 180_000, 402_000, 485_000].map((ms) => counts(1, start + ms))).toEqual([true, false, false, false, false, false, false]);
  });

  it("counts a later return, and another user on the same phone", () => {
    const counts = createOpenCounter();
    expect(counts(1, 0)).toBe(true);
    expect(counts(1, SAME_VISIT_MS)).toBe(true);
    expect(counts(2, SAME_VISIT_MS + 1)).toBe(true);
  });
});
