import type { ASRResult } from "./asr/types";
import { capWords } from "./delivery";
import { checkLanguage } from "./language";

/**
 * Quality gate. A recording that cannot be graded fairly gets "retry", never
 * a bad grade (PRD design rule). Runs after speech-to-text and before the LLM.
 */

/** "no_timestamps" is no longer given: such a rep is graded, with pace and pauses "not measured". Old rows have it. */
export const RETRY_REASONS = ["silent", "too_short", "noisy", "non_english", "no_timestamps"] as const;
export type RetryReason = (typeof RETRY_REASONS)[number];

export const RETRY_MESSAGES: Record<RetryReason, string> = {
  silent: "We could not hear any speech. Check your microphone and try again.",
  too_short: "That was too short to grade. Speak for at least 10 seconds (most good answers take 60 to 90) and try again.",
  noisy: "The recording was too noisy or unclear to grade fairly. Move somewhere quieter, hold the phone closer, and try again.",
  non_english: "This course is English only. Answer in English and try again.",
  no_timestamps: "We could not measure your delivery on that recording. Please try again.",
};

export const MIN_DURATION_MS = 10_000;
export const MIN_WORDS = 15;
/** Mean word probability below this means the transcript cannot be trusted, unless the provider sets its own limit. */
export const MIN_MEAN_CONFIDENCE = 0.55;

export type GateResult = { ok: true } | { ok: false; reason: RetryReason; message: string };

/** `nonEnglishMinProb`: how sure the language detector must be before an answer counts as not English. */
export function checkQuality(asr: ASRResult, options: { nonEnglishMinProb?: number } = {}): GateResult {
  const words = capWords(asr.words);

  if (words.length === 0 || asr.transcript.trim().length === 0) return fail("silent");

  // Language before length: a short answer in Hindi should hear "English only".
  if (!checkLanguage(asr.transcript, asr.language, asr.languageProbability, options.nonEnglishMinProb).english) {
    return fail("non_english");
  }

  if (asr.durationMs < MIN_DURATION_MS || words.length < MIN_WORDS) return fail("too_short");

  const meanConfidence = asr.meanConfidence ?? words.reduce((sum, w) => sum + w.confidence, 0) / words.length;
  if (meanConfidence < (asr.minMeanConfidence ?? MIN_MEAN_CONFIDENCE)) return fail("noisy");

  return { ok: true };
}

function fail(reason: RetryReason): GateResult {
  return { ok: false, reason, message: RETRY_MESSAGES[reason] };
}
