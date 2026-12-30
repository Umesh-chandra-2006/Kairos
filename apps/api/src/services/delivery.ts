import type { Band } from "@kairos/db/schema";
import type { ASRResult, ASRWord } from "./asr/types";

/**
 * Deterministic delivery stats. These are the ONLY delivery numbers in a grade
 * and they come exclusively from ASR word timestamps: the LLM never measures
 * delivery. Pure functions, no I/O.
 */

/** The 90-second cap is a product rule: anything spoken after it is not graded. */
export const MAX_TAKE_MS = 90_000;

/** PRD: pauses over 2 seconds. */
export const LONG_PAUSE_MS = 2_000;

/**
 * An unbroken stretch of voice with no words in it, this long or longer, is humming, a tune or a noise,
 * not a hesitation. Set on 2026-12-30: a real hum had 2.05 s; 13 recordings of normal speech, ums
 * included, had 0.70 s at most, and 1.14 s with noise added.
 */
export const WORDLESS_MIN_MS = 1_500;

/** um, umm, uhm, uh, ah, er, erm, hmm, mm, however long: sounds, not words. */
const HESITATION = /^(?:u+h*m+|u+h+|a+h+|e+r+m*|h+m+|m{2,})$/;
const FILLER_WORDS = new Set(["basically", "actually", "literally"]);
const FILLER_PHRASES: Array<[string, string]> = [
  ["i", "mean"],
  ["kind", "of"],
  ["sort", "of"],
];

export interface DeliveryStats {
  durationSec: number;
  /** Words said, without hesitation sounds, so that a string of ums does not read as a faster pace. */
  wordCount: number;
  /** Words per minute over the whole take. Null when it could not be measured. */
  wpm: number | null;
  /** Count of filler words and phrases. */
  fillers: number;
  /** The one or two fillers said most. */
  topFillers?: string[];
  /** Count of gaps between words longer than 2 seconds. Null when they could not be measured. */
  pauses: number | null;
  longestPauseMs: number;
  /** The longest stretch of voice without words, however short. Null or absent: not measured. */
  wordless?: { startMs: number; ms: number } | null;
}

/** Humming or another sound without words, long enough to tell the user about; else null. */
export function wordlessSound(wordless: DeliveryStats["wordless"]): { startMs: number; ms: number } | null {
  return wordless && wordless.ms >= WORDLESS_MIN_MS && wordless.startMs < MAX_TAKE_MS ? wordless : null;
}

/** True for um, uh and other hesitation sounds. */
export function isHesitation(word: string): boolean {
  return HESITATION.test(normalizeWord(word));
}

export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
}

/** Drops anything after the 90-second cap and orders words by start time. */
export function capWords(words: ASRWord[]): ASRWord[] {
  return words.filter((w) => w.startMs < MAX_TAKE_MS).sort((a, b) => a.startMs - b.startMs);
}

/** One spelling for each hesitation sound, however long it was drawn out. */
function fillerName(token: string): string {
  if (!HESITATION.test(token)) return token;
  if (token.startsWith("u")) return token.endsWith("m") ? "um" : "uh";
  return token.startsWith("a") ? "ah" : token.startsWith("e") ? "er" : "hmm";
}

export function countFillers(words: ASRWord[]): number {
  return findFillers(words).length;
}

/** Every filler that was said, in order. */
export function findFillers(words: ASRWord[]): string[] {
  const spoken = words.filter((w) => normalizeWord(w.word));
  const tokens = spoken.map((w) => normalizeWord(w.word));
  const comma = (i: number) => /,$/.test(spoken[i]?.word.trim() ?? "");
  const found: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (HESITATION.test(tokens[i]!) || FILLER_WORDS.has(tokens[i]!)) {
      found.push(fillerName(tokens[i]!));
      continue;
    }
    // "so, you know, I left" has a filler; "do you know Python" does not.
    if (tokens[i] === "you" && tokens[i + 1] === "know" && (comma(i + 1) || comma(i - 1))) {
      found.push("you know");
      i++;
      continue;
    }
    if (FILLER_PHRASES.some(([a, b]) => tokens[i] === a && tokens[i + 1] === b)) {
      found.push(`${tokens[i]} ${tokens[i + 1]}`);
      i++;
    }
  }
  return found;
}

/** The one or two fillers said most, for the tip. */
function mostUsed(fillers: string[]): string[] {
  const counts = new Map<string, number>();
  for (const f of fillers) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name);
}

/**
 * `pauseWords`: the words to measure pauses on, when another model timed them better.
 * `measured`: what the word times are good enough for; the rest is null, never a guess.
 */
export function computeDeliveryStats(
  words: ASRWord[],
  durationMs: number,
  pauseWords: ASRWord[] = words,
  measured: { pace: boolean; pauses: boolean } = { pace: true, pauses: true },
): DeliveryStats {
  const clean = capWords(words);
  const cappedMs = Math.min(Math.max(durationMs, 0), MAX_TAKE_MS);
  const durationSec = round(cappedMs / 1000, 1);
  if (clean.length === 0 || cappedMs <= 0) {
    return { durationSec, wordCount: 0, wpm: 0, fillers: 0, pauses: 0, longestPauseMs: 0 };
  }

  const fillers = findFillers(clean);
  const wordCount = clean.filter((w) => !isHesitation(w.word)).length;
  let pauses = 0;
  let longestPauseMs = 0;
  const timed = measured.pauses ? capWords(pauseWords) : [];
  for (let i = 1; i < timed.length; i++) {
    const gap = timed[i]!.startMs - timed[i - 1]!.endMs;
    if (gap > LONG_PAUSE_MS) {
      pauses++;
      longestPauseMs = Math.max(longestPauseMs, gap);
    }
  }

  return {
    durationSec,
    wordCount,
    wpm: measured.pace ? round(wordCount / (cappedMs / 60_000), 1) : null,
    fillers: fillers.length,
    topFillers: mostUsed(fillers),
    pauses: measured.pauses ? pauses : null,
    longestPauseMs,
  };
}

/** Everything measured on one transcribed recording. */
export function measureDelivery(asr: ASRResult): DeliveryStats {
  const stats = computeDeliveryStats(capWords(asr.words), Math.min(asr.durationMs, MAX_TAKE_MS), asr.pauseWords, {
    pace: asr.hasRealTimestamps,
    pauses: asr.hasRealTimestamps && asr.pausesMeasured !== false,
  });
  return { ...stats, wordless: asr.wordless ?? null };
}

/**
 * Maps the stats onto the three bands. Thresholds are a starting point and
 * should be tuned on real cohort recordings.
 * - Needs Work: pace under 90 or over 190 wpm, more than 6 fillers a minute, or 4+ long pauses.
 * - Strong: pace 110 to 170 wpm, at most 2 fillers a minute, at most 1 long pause, no humming.
 * - Solid: everything in between.
 * Null when the pace was not measured: fillers alone do not make a delivery band. Pauses that
 * were not measured are left out of the judgement.
 */
export function bandDelivery(stats: DeliveryStats): Band | null {
  if (stats.wpm === null) return null;
  const pauses = stats.pauses ?? 0;
  const minutes = stats.durationSec / 60;
  const fillersPerMin = minutes > 0 ? stats.fillers / minutes : 0;

  if (stats.wpm < 90 || stats.wpm > 190) return "needs_work";
  if (fillersPerMin > 6) return "needs_work";
  if (pauses >= 4) return "needs_work";

  const strong = stats.wpm >= 110 && stats.wpm <= 170 && fillersPerMin <= 2 && pauses <= 1 && !wordlessSound(stats.wordless);
  return strong ? "strong" : "solid";
}

/**
 * One instruction for the next rep, chosen deterministically from the stats.
 * Used when delivery is the weakest of the three bands.
 */
export function deliveryActionItem(stats: DeliveryStats): string {
  const pace = stats.wpm ?? 0;
  const pauses = stats.pauses ?? 0;
  const minutes = stats.durationSec / 60;
  const fillersPerMin = minutes > 0 ? stats.fillers / minutes : 0;
  const wpm = Math.round(pace);

  if (pace > 190) {
    return `You spoke at about ${wpm} words a minute, which is hard to follow. Next rep, stop for one breath after every sentence.`;
  }
  if (pace > 0 && pace < 90) {
    return `You spoke at about ${wpm} words a minute, which sounds unsure. Next rep, plan your first two sentences in the prep time and say them without stopping.`;
  }
  if (pauses >= 4) {
    return `You stopped for more than 2 seconds ${pauses} times. Next rep, note three points in the prep time and move to the next one when you get stuck.`;
  }
  if (fillersPerMin > 6) {
    const names = (stats.topFillers ?? []).map((f) => `"${f}"`).join(" and ");
    return `You used ${stats.fillers} filler words${names ? `, mostly ${names}` : ""}. Next rep, stay silent for a moment when you need to think, instead of filling the gap.`;
  }
  if (pauses > 1) {
    return `You stopped for more than 2 seconds ${pauses} times. Next rep, decide your closing line before you start so you always know where you are going.`;
  }
  if (fillersPerMin > 2) {
    return `You used ${stats.fillers} filler words. Next rep, slow down a little at the start of each sentence so you do not need them.`;
  }
  const sound = wordlessSound(stats.wordless);
  if (sound) {
    return `Kairos heard about ${Math.round(sound.ms / 1000)} seconds of humming or another sound without words. Next rep, use words from start to end, and stay silent when you need to think.`;
  }
  if (pace > 170) {
    return `You spoke at about ${wpm} words a minute. Next rep, slow down slightly on your most important sentence.`;
  }
  return `You spoke at about ${wpm} words a minute. Next rep, pick up the pace a little so you sound more sure.`;
}

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}
