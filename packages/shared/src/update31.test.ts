import { describe, expect, it } from "vitest";
import { appFileUrl, shortDate, isOlderVersion, lastAnswer, radarCaption, wordlessText, type PathView } from "./index";

describe("isOlderVersion", () => {
  it("compares number by number", () => {
    expect(isOlderVersion("3.0.0", "3.1.0")).toBe(true);
    expect(isOlderVersion("3.9.0", "3.10.0")).toBe(true);
    expect(isOlderVersion("3.1.0", "3.1.0")).toBe(false);
    expect(isOlderVersion("3.2.0", "3.1.9")).toBe(false);
    expect(isOlderVersion("4.0.0", "3.9.9")).toBe(false);
  });
  it("stays quiet when either version is missing or unreadable", () => {
    for (const odd of [null, undefined, "", "3.1", "latest"]) {
      expect(isOlderVersion(odd, "3.1.0")).toBe(false);
      expect(isOlderVersion("3.0.0", odd)).toBe(false);
    }
  });
});

describe("radarCaption", () => {
  it("says how much the picture rests on", () => {
    expect(radarCaption(0).title).toMatch(/Nothing/);
    expect(radarCaption(1).title).toContain("1 answer");
    expect(radarCaption(2).title).toContain("2 answers");
    expect(radarCaption(4)).toMatchObject({ title: null, text: expect.stringContaining("last 4 answers") });
    expect(radarCaption(30).text).toContain("last 5 answers");
  });
});

describe("lastAnswer", () => {
  it("finds the newest answer in any unit", () => {
    const lesson = (id: number, take: number | null) => ({ id, latestTake: take && { id: take } });
    const path = { units: [{ lessons: [lesson(1, 9), lesson(2, null)] }, { lessons: [lesson(3, 4)] }] } as unknown as PathView;
    expect(lastAnswer(path)?.lesson.id).toBe(1);
    expect(lastAnswer({ units: [{ lessons: [lesson(2, null)] }] } as unknown as PathView)).toBeNull();
  });
});

it("words the humming note with its length and place", () => {
  expect(wordlessText({ atSec: 2, seconds: 3 })).toContain("about 3 seconds of humming or another sound without words, from 0:02");
});

describe("shortDate", () => {
  it("writes the day before the month, without a leading zero", () => {
    expect(shortDate("2026-12-29")).toBe("Tue 29 Dec");
    expect(shortDate("2027-01-03")).toBe("Sun 3 Jan");
  });
});

describe("appFileUrl", () => {
  it("names one release, never the newest one", () => {
    expect(appFileUrl("3.1.1")).toBe("https://github.com/Umesh-chandra-2006/Kairos/releases/download/v3.1.1/Kairos.apk");
  });
});
