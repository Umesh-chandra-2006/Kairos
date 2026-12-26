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
    ...(overrides.languageProbability !== undefined ? { languageProbability: overrides.languageProbability } : {}),
    ...(overrides.minMeanConfidence !== undefined ? { minMeanConfidence: overrides.minMeanConfidence } : {}),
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

  it("lets an English answer through when a word or two came out in another script", () => {
    expect(checkLanguage(`${ENGLISH} मतलब it worked`, "en")).toEqual({ detectedLanguage: "en", english: true, reason: null });
    expect(checkLanguage(`${ENGLISH} at अनुराग విశ్వవిద్యాలయం`, "en").english).toBe(true);
    expect(checkQuality(asr({ text: `${ENGLISH} हाँ` }))).toEqual({ ok: true });
  });

  it("flags an answer that mixes in a lot of Hindi, whichever script it is in", () => {
    expect(checkLanguage("मैं final year student हूँ और I like coding", "en").english).toBe(false);
    const mixed = "I built the app और yeh project mein hum ne kaam kiya toh it was good लेकिन deadline ka issue tha aur nahi hua";
    expect(checkLanguage(mixed, "en").english).toBe(false);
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

  it("treats an unsure non-English guess as accented English", () => {
    expect(checkLanguage(ENGLISH, "hi", 0.55).english).toBe(true);
    expect(checkLanguage(ENGLISH, "ur", 0.79).english).toBe(true);
  });

  it("flags when the detector is sure it heard another language", () => {
    const result = checkLanguage(ENGLISH, "hi", 0.93);
    expect(result).toMatchObject({ english: false, detectedLanguage: "hi" });
    expect(result.reason).toContain("93% sure");
    expect(checkLanguage(ENGLISH, "te", 0.8).english).toBe(false);
  });

  it("uses the given threshold", () => {
    expect(checkLanguage(ENGLISH, "hi", 0.85, 0.9).english).toBe(true);
    expect(checkLanguage(ENGLISH, "hi", 0.6, 0.5).english).toBe(false);
  });
});

describe("checkQuality", () => {
  it("passes a clear English answer", () => {
    expect(checkQuality(asr())).toEqual({ ok: true });
  });

  it("passes accented English the detector was unsure about, and passes the threshold through", () => {
    expect(checkQuality(asr({ language: "hi", languageProbability: 0.6 }))).toEqual({ ok: true });
    expect(checkQuality(asr({ language: "hi", languageProbability: 0.6 }), { nonEnglishMinProb: 0.5 })).toMatchObject({
      ok: false,
      reason: "non_english",
    });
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
    // A provider with its own scale sets its own limit.
    expect(checkQuality(asr({ confidence: 0.7 }))).toEqual({ ok: true });
    expect(checkQuality(asr({ confidence: 0.7, minMeanConfidence: 0.75 }))).toMatchObject({ ok: false, reason: "noisy" });
  });

  it("asks for a retry on non-English speech, even when short", () => {
    expect(checkQuality(asr({ language: "hi" }))).toMatchObject({ ok: false, reason: "non_english" });
    expect(checkQuality(asr({ text: "मैं एक छात्र हूँ", durationMs: 4_000 }))).toMatchObject({ ok: false, reason: "non_english" });
  });

  it("lets an answer through when its words could not be timed", () => {
    expect(checkQuality(asr({ hasRealTimestamps: false }))).toEqual({ ok: true });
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
