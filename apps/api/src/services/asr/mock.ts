import type { ASRProvider, ASRResult, ASRWord } from "./types";

const DEFAULT_TRANSCRIPT =
  "I am a final year computer science student at my college. Over the last year I built a food delivery app with two friends, " +
  "where I wrote the order tracking service and cut the page load time by half. Before that I did an internship where I fixed " +
  "bugs in a billing system. I enjoy backend work the most, so next I want a role where I can build services that many people use. " +
  "That is why this role is a good fit for me.";

/** Spreads words evenly over the duration, 80% speech and 20% gap per slot. */
export function wordsFromText(text: string, durationMs: number): ASRWord[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  const slot = tokens.length > 0 ? durationMs / tokens.length : 0;
  return tokens.map((word, i) => ({
    word,
    startMs: Math.round(i * slot),
    endMs: Math.round(i * slot + slot * 0.8),
    confidence: 0.95,
  }));
}

export interface MockAsrFixture {
  transcript?: string;
  words?: ASRWord[];
  language?: string;
  durationMs?: number;
  hasRealTimestamps?: boolean;
  wordless?: { startMs: number; ms: number };
}

/**
 * Deterministic ASR for tests and for local development without faster-whisper.
 * If the "audio" bytes are JSON of the form `{"mockAsr": {...}}` that fixture is
 * returned, so tests can drive every quality-gate and delivery path. Any other
 * bytes produce a fixed 40-second English transcript.
 */
export class MockASRProvider implements ASRProvider {
  readonly name = "mock";
  readonly modelVersion = "mock-asr@1";

  async transcribe(audio: Buffer, _mimeType: string): Promise<ASRResult> {
    const fixture = parseFixture(audio);
    const durationMs = fixture.durationMs ?? 40_000;
    const words = fixture.words ?? wordsFromText(fixture.transcript ?? DEFAULT_TRANSCRIPT, durationMs);
    return {
      transcript: fixture.transcript ?? words.map((w) => w.word).join(" "),
      words,
      language: fixture.language ?? "en",
      durationMs,
      provider: this.name,
      modelVersion: this.modelVersion,
      hasRealTimestamps: fixture.hasRealTimestamps ?? true,
      wordless: fixture.wordless,
    };
  }
}

function parseFixture(audio: Buffer): MockAsrFixture {
  if (audio.length === 0 || audio[0] !== 0x7b /* { */) return {};
  try {
    const parsed = JSON.parse(audio.toString("utf8")) as { mockAsr?: MockAsrFixture };
    return parsed.mockAsr ?? {};
  } catch {
    return {};
  }
}
