import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WATCH_LATER_MS, WATCH_SOON_MS, watchTake } from "./watchTake";

type Seen = { status: "pending" | "graded" | "ungraded"; gradeSoon: boolean };
const soon: Seen = { status: "pending", gradeSoon: true };
const later: Seen = { status: "pending", gradeSoon: false };
const graded: Seen = { status: "graded", gradeSoon: false };

describe("watchTake", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function watch(answers: Array<Seen | Error>) {
    const seen: Seen[] = [];
    let reads = 0;
    const stop = watchTake({
      read: async () => {
        const next = answers[Math.min(reads++, answers.length - 1)]!;
        if (next instanceof Error) throw next;
        return next;
      },
      onTake: (t) => void seen.push(t),
    });
    return { seen, stop, reads: () => reads };
  }

  it("looks every few seconds until the grade is in, then stops", async () => {
    const w = watch([soon, new Error("no connection"), soon, graded]);
    await vi.advanceTimersByTimeAsync(WATCH_SOON_MS * 3);
    expect(w.seen.at(-1)).toEqual(graded);
    await vi.advanceTimersByTimeAsync(WATCH_LATER_MS * 5);
    expect(w.reads()).toBe(4);
  });

  it("slows down when the grade has to wait, and stops when told", async () => {
    const w = watch([later]);
    await vi.advanceTimersByTimeAsync(WATCH_LATER_MS - 1);
    expect(w.reads()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.reads()).toBe(2);
    w.stop();
    await vi.advanceTimersByTimeAsync(WATCH_LATER_MS * 5);
    expect(w.reads()).toBe(2);
  });
});
