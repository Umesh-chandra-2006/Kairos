/**
 * Conservative English-only gate. A take is flagged only on clear evidence:
 * the speech-to-text detector is sure it heard another language, the
 * transcript has non-Latin script, or it is mostly Hinglish function words.
 * A few Hindi words in an English answer are normal Indian-English speech and
 * must NOT flag, and neither must an accent that makes the detector unsure.
 */

export interface LanguageCheck {
  detectedLanguage: string;
  english: boolean;
  reason: string | null;
}

const DEVANAGARI = /[ऀ-ॿ]/;
const OTHER_NON_LATIN = /[؀-ۿঀ-৿਀-ൿ]/;

// High-frequency Hindi-in-Latin-script tokens that survive code-switching.
const HINGLISH_TOKENS = new Set([
  "hai", "hain", "nahi", "nahin", "kya", "kyun", "kyu", "aur", "matlab", "bhi",
  "toh", "ka", "ki", "ke", "ko", "se", "mein", "yeh", "woh",
  "karo", "karna", "karke", "liye", "wala", "wali", "tha", "thi", "hum",
]);

/** Below this, a non-English guess from the detector is treated as accented English. */
export const DEFAULT_NON_ENGLISH_MIN_PROB = 0.8;

export function checkLanguage(
  transcript: string,
  asrLanguage?: string,
  asrProbability?: number,
  minProbability = DEFAULT_NON_ENGLISH_MIN_PROB,
): LanguageCheck {
  if (DEVANAGARI.test(transcript)) {
    return { detectedLanguage: "hi", english: false, reason: "Devanagari script in transcript" };
  }
  if (OTHER_NON_LATIN.test(transcript)) {
    return { detectedLanguage: "non-en", english: false, reason: "non-Latin script in transcript" };
  }

  const tokens = transcript.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const hinglish = tokens.filter((t) => HINGLISH_TOKENS.has(t)).length;
  const ratio = tokens.length > 0 ? hinglish / tokens.length : 0;
  if (tokens.length >= 20 && ratio > 0.35) {
    return { detectedLanguage: "hi-latn", english: false, reason: "mostly Hinglish transcript" };
  }

  const lang = asrLanguage?.toLowerCase();
  if (lang && lang !== "en" && lang !== "unknown" && (asrProbability === undefined || asrProbability >= minProbability)) {
    const sure = asrProbability === undefined ? "" : ` (${Math.round(asrProbability * 100)}% sure)`;
    return { detectedLanguage: lang, english: false, reason: `speech-to-text heard "${lang}"${sure}` };
  }

  return { detectedLanguage: "en", english: true, reason: null };
}
