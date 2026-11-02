import { describe, expect, it } from "vitest";
import { wordsFromText } from "./asr/mock";
import type { ASRResult } from "./asr/types";
import { checkLanguage } from "./language";
import { checkQuality } from "./qualityGate";

const ENGLISH =
  "I am a final year student and I built a food delivery app with two friends where I wrote the order tracking service and cut the page load time by half";

function asr(overrides: Partial<ASRResult> & { text?: string; confidence?: number } = {}): ASRResult {
  const durationMs = overrides.durationMs ?? 30_000;
  const text = overrides.text ?? ENGLISH;
  const words = (overrides.words ?? wordsFromText(text, durationMs)).map((w) => ({
    ...w,
    confidence: overrides.confidence ?? w.confidence,
  }));
  return {
    transcript: overrides.transcript ?? text,
    words,
    language: overrides.language ?? "en",
    durationMs,
    provider: "mock",
    modelVersion: "mock",
    hasRealTimestamps: overrides.hasRealTimestamps ?? true,
  };
}

describe("checkLanguage", () => {
  it("accepts English, including a few Hindi words", () => {
    expect(checkLanguage(ENGLISH, "en").english).toBe(true);
    expect(checkLanguage(`${ENGLISH} matlab it worked yaar`, "en").english).toBe(true);
  });

  it("flags Devanagari and other non-Latin scripts", () => {
    expect(checkLanguage("मैं एक छात्र हूँ", "hi").english).toBe(false);
    expect(checkLanguage("நான் ஒரு மாணவன்", "ta").english).toBe(false);
  });

  it("flags a mostly Hinglish transcript", () => {
    const hinglish = "mein kya karna hai yeh toh nahi hai aur woh bhi nahi tha ki hum se ka ke ko liye wala thi hain kyun";
    expect(checkLanguage(hinglish, "en").english).toBe(false);
  });

  it("flags when speech-to-text detected another language", () => {
    const result = checkLanguage("some latin script text", "hi");
    expect(result.english).toBe(false);
    expect(result.detectedLanguage).toBe("hi");
  });
});

describe("checkQuality", () => {
  it("passes a clear English answer", () => {
    expect(checkQuality(asr())).toEqual({ ok: true });
  });

  it("asks for a retry on silence", () => {
    const result = checkQuality(asr({ words: [], transcript: "" }));
    expect(result).toMatchObject({ ok: false, reason: "silent" });
  });

  it("asks for a retry when too short", () => {
    expect(checkQuality(asr({ durationMs: 6_000 }))).toMatchObject({ ok: false, reason: "too_short" });
    expect(checkQuality(asr({ text: "hello this is a short answer" }))).toMatchObject({ ok: false, reason: "too_short" });
  });

  it("asks for a retry on a noisy, low-confidence recording", () => {
    expect(checkQuality(asr({ confidence: 0.3 }))).toMatchObject({ ok: false, reason: "noisy" });
  });

  it("asks for a retry on non-English speech, even when short", () => {
    expect(checkQuality(asr({ language: "hi" }))).toMatchObject({ ok: false, reason: "non_english" });
    expect(checkQuality(asr({ text: "मैं एक छात्र हूँ", durationMs: 4_000 }))).toMatchObject({ ok: false, reason: "non_english" });
  });

  it("asks for a retry when word timestamps are not real", () => {
    expect(checkQuality(asr({ hasRealTimestamps: false }))).toMatchObject({ ok: false, reason: "no_timestamps" });
  });

  it("always gives the user a message and never a grade", () => {
    const result = checkQuality(asr({ confidence: 0.3 }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message.length).toBeGreaterThan(20);
      expect(result).not.toHaveProperty("contentBand");
    }
  });
});
