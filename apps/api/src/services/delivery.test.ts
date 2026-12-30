import { describe, expect, it } from "vitest";
import type { ASRWord } from "./asr/types";
import { wordsFromText } from "./asr/mock";
import { bandDelivery, computeDeliveryStats, countFillers, deliveryActionItem, MAX_TAKE_MS, type DeliveryStats } from "./delivery";

function w(word: string, startMs: number, endMs: number): ASRWord {
  return { word, startMs, endMs, confidence: 0.9 };
}

function stats(overrides: Partial<DeliveryStats>): DeliveryStats {
  return { durationSec: 60, wordCount: 140, wpm: 140, fillers: 0, pauses: 0, longestPauseMs: 0, ...overrides };
}

describe("computeDeliveryStats", () => {
  it("computes words per minute over the whole take", () => {
    const words = wordsFromText(Array.from({ length: 120 }, () => "word").join(" "), 60_000);
    const s = computeDeliveryStats(words, 60_000);
    expect(s.wordCount).toBe(120);
    expect(s.wpm).toBe(120);
    expect(s.durationSec).toBe(60);
  });

  it("counts only gaps longer than 2 seconds as pauses", () => {
    const words = [
      w("one", 0, 500),
      w("two", 2_500, 3_000), // gap exactly 2000 ms: not a pause
      w("three", 5_001, 5_500), // gap 2001 ms: pause
      w("four", 6_200, 6_700), // gap 700 ms: not a pause (v0.2 counted this; the PRD does not)
      w("five", 10_700, 11_000), // gap 4000 ms: pause
    ];
    const s = computeDeliveryStats(words, 12_000);
    expect(s.pauses).toBe(2);
    expect(s.longestPauseMs).toBe(4_000);
  });

  it("counts filler words and two-word filler phrases, ignoring case and punctuation", () => {
    const text = "Um, so I basically built it. You know, it was, uh, hard. I mean it. Kind of. Actually yes.";
    expect(countFillers(wordsFromText(text, 20_000))).toBe(7);
  });

  it("does not count ordinary uses of 'like', 'know' or 'mean'", () => {
    const text = "I like Java and I know what the average or mean value is";
    expect(countFillers(wordsFromText(text, 10_000))).toBe(0);
  });

  it("counts hesitation sounds however they are written", () => {
    expect(countFillers(wordsFromText("Umm hmm ahh erm er uhm mm Uh, um...", 10_000))).toBe(9);
    expect(countFillers(wordsFromText("a her am home hum era", 10_000))).toBe(0);
  });

  it("counts 'you know' only where a comma sets it apart", () => {
    expect(countFillers(wordsFromText("So, you know, I left", 10_000))).toBe(1);
    expect(countFillers(wordsFromText("Do you know Python", 10_000))).toBe(0);
  });

  it("leaves hesitation sounds out of the pace", () => {
    const s = computeDeliveryStats(wordsFromText("Um, I uh built it", 60_000), 60_000);
    expect(s).toMatchObject({ wordCount: 3, wpm: 3, fillers: 2 });
  });

  it("ignores everything after the 90 second cap", () => {
    const words = [w("early", 1_000, 1_400), w("late", MAX_TAKE_MS + 10, MAX_TAKE_MS + 400)];
    const s = computeDeliveryStats(words, 120_000);
    expect(s.wordCount).toBe(1);
    expect(s.durationSec).toBe(90);
  });

  it("returns zeros for an empty take", () => {
    expect(computeDeliveryStats([], 0)).toEqual({ durationSec: 0, wordCount: 0, wpm: 0, fillers: 0, pauses: 0, longestPauseMs: 0 });
  });

  it("sorts out-of-order words before measuring gaps", () => {
    const s = computeDeliveryStats([w("b", 3_000, 3_400), w("a", 0, 400)], 4_000);
    expect(s.pauses).toBe(1);
  });
});

describe("bandDelivery", () => {
  it("gives Strong for a steady pace with few fillers and pauses", () => {
    expect(bandDelivery(stats({ wpm: 140, fillers: 2, pauses: 1 }))).toBe("strong");
  });

  it("gives Needs Work when too slow or too fast", () => {
    expect(bandDelivery(stats({ wpm: 80 }))).toBe("needs_work");
    expect(bandDelivery(stats({ wpm: 200 }))).toBe("needs_work");
  });

  it("gives Needs Work for many fillers or many long pauses", () => {
    expect(bandDelivery(stats({ fillers: 7 }))).toBe("needs_work");
    expect(bandDelivery(stats({ pauses: 4 }))).toBe("needs_work");
  });

  it("gives Solid in between", () => {
    expect(bandDelivery(stats({ wpm: 100 }))).toBe("solid");
    expect(bandDelivery(stats({ fillers: 4 }))).toBe("solid");
    expect(bandDelivery(stats({ pauses: 2 }))).toBe("solid");
  });

  it("scales the filler limit by duration", () => {
    // 4 fillers in 30 seconds is 8 a minute.
    expect(bandDelivery(stats({ durationSec: 30, fillers: 4 }))).toBe("needs_work");
  });
});

describe("deliveryActionItem", () => {
  it("names the measured problem and gives one instruction", () => {
    expect(deliveryActionItem(stats({ wpm: 205 }))).toMatch(/205 words a minute/);
    expect(deliveryActionItem(stats({ wpm: 70 }))).toMatch(/70 words a minute/);
    expect(deliveryActionItem(stats({ pauses: 5 }))).toMatch(/5 times/);
    expect(deliveryActionItem(stats({ fillers: 9 }))).toMatch(/9 filler words/);
  });

  it("never contains a numeric score", () => {
    for (const s of [stats({ wpm: 205 }), stats({ pauses: 5 }), stats({ fillers: 9 }), stats({})]) {
      expect(deliveryActionItem(s)).not.toMatch(/\d+\s*(\/|out of)\s*10/);
    }
  });
});

describe("pauses timed by another model", () => {
  it("counts pauses on the better-timed words, and words and fillers on the others", () => {
    const at = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs, confidence: 1 });
    const loose = [at("I", 0, 200), at("um", 300, 500), at("study", 2_800, 3_000)];
    const tight = [at("I", 0, 200), at("um", 300, 1_400), at("study", 2_600, 3_000)];
    expect(computeDeliveryStats(loose, 10_000).pauses).toBe(1);
    expect(computeDeliveryStats(loose, 10_000, tight)).toMatchObject({ pauses: 0, wordCount: 2, fillers: 1 });
  });
});

describe("words that could not be timed", () => {
  const words = wordsFromText("um " + Array.from({ length: 30 }, () => "word").join(" "), 60_000);

  it("reports no pace and no pauses instead of numbers from made-up times, and gives no band", () => {
    const s = computeDeliveryStats(words, 60_000, undefined, { pace: false, pauses: false });
    expect(s).toMatchObject({ wpm: null, pauses: null, fillers: 1, wordCount: 30 });
    expect(bandDelivery(s)).toBeNull();
  });

  it("judges pace and fillers when only the pauses could not be measured", () => {
    const s = computeDeliveryStats(words, 60_000, undefined, { pace: true, pauses: false });
    expect(s).toMatchObject({ wpm: 30, pauses: null });
    expect(bandDelivery(stats({ pauses: null }))).toBe("strong");
  });
});

describe("the filler tip", () => {
  const tip = (text: string) => deliveryActionItem(computeDeliveryStats(wordsFromText(text, 30_000), 30_000));
  const rest = Array.from({ length: 60 }, () => "word").join(" ");

  it("names the fillers that were said, and no others", () => {
    expect(tip(`Um umm uhm uh um ${rest}`)).toMatch(/^You used 5 filler words, mostly "um" and "uh"\./);
    expect(tip(`actually actually actually actually ${rest}`)).toMatch(/4 filler words, mostly "actually"\./);
    expect(tip(`Um um um um ${rest}`)).not.toContain("basically");
  });
});

describe("sound without words", () => {
  const steady = { durationSec: 60, wordCount: 130, wpm: 130, fillers: 0, pauses: 0, longestPauseMs: 0 };
  it("caps delivery at Solid from 1.5 seconds on, and says so", () => {
    expect(bandDelivery({ ...steady, wordless: { startMs: 2_000, ms: 1_500 } })).toBe("solid");
    expect(deliveryActionItem({ ...steady, wordless: { startMs: 2_000, ms: 2_900 } })).toContain("about 3 seconds of humming");
  });
  it("leaves ums, no sound, no measurement and anything after 90 seconds alone", () => {
    for (const wordless of [{ startMs: 0, ms: 1_490 }, { startMs: 90_000, ms: 4_000 }, null, undefined]) {
      expect(bandDelivery({ ...steady, wordless })).toBe("strong");
    }
  });
  it("never lifts a weaker band", () => {
    expect(bandDelivery({ ...steady, wpm: 80, wordless: { startMs: 0, ms: 5_000 } })).toBe("needs_work");
  });
});
