/**
 * Conservative English-only gate. A take is flagged only on clear evidence:
 * the speech-to-text detector is sure it heard another language, a good part of
 * the transcript is in another script, or it is mostly Hinglish function words.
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
/** This share of words in another script makes the answer not English. One word or name does not. */
const OTHER_SCRIPT_MAX_SHARE = 0.25;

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
  // \p{M}: vowel signs, which are part of the word in Indian scripts.
  const tokens = transcript.toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  const devanagari = tokens.filter((t) => DEVANAGARI.test(t)).length;
  const otherScript = tokens.filter((t) => !DEVANAGARI.test(t) && OTHER_NON_LATIN.test(t)).length;
  if (devanagari + otherScript > tokens.length * OTHER_SCRIPT_MAX_SHARE) {
    return devanagari >= otherScript
      ? { detectedLanguage: "hi", english: false, reason: "much of the transcript is in Devanagari script" }
      : { detectedLanguage: "non-en", english: false, reason: "much of the transcript is in a non-Latin script" };
  }

  // Hindi counts the same whichever script it was written in.
  const hinglish = devanagari + tokens.filter((t) => HINGLISH_TOKENS.has(t)).length;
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
