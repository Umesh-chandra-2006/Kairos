import { and, asc, eq, isNull, lt } from "drizzle-orm";
import { getEnv } from "@kairos/config";
import type { DB } from "@kairos/db/client";
import { takes } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { ASRBusyError, getASRProvider } from "./asr";
import { getAudioStorage } from "./audioStorage";
import { bandDelivery, capWords, computeDeliveryStats, MAX_TAKE_MS } from "./delivery";
import { heldActionItem } from "./grader";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";
import { checkQuality, type RetryReason } from "./qualityGate";
import { cloudSpeechAllowed, getUser, speechTerms } from "./user.service";

/** What the user reads while their recording waits for speech-to-text. */
export const RECORDING_HELD_TEXT = "Your recording is safe and your rep counts. Your feedback is on its way; you do not need to record again.";

/** The rep already counted, so a recording that turns out not to be gradable is explained, never asked for again. */
const NOT_GRADABLE: Record<RetryReason, string> = {
  silent: "We could not hear any speech in this one. Your rep still counts. Next time, check your microphone first.",
  too_short: "This one was too short to grade. Your rep still counts. Next time, speak for at least 10 seconds.",
  noisy: "This one was too noisy to grade fairly. Your rep still counts. Next time, find a quieter place and hold the phone closer.",
  non_english: "This course is English only, so this one has no grade. Your rep still counts. Next time, answer in English.",
  no_timestamps: "We could not measure this one. Your rep still counts.",
};
const LOST_TEXT = "We could not turn this recording into text, so it has no feedback. That is our fault: your rep still counts.";

const FIRST_WAIT_MS = 10 * 60_000;
const LONGEST_WAIT_MS = 6 * 60 * 60_000;
/** This many failures in a row mean speech-to-text itself is down, not one bad file. */
const STOP_AFTER_FAILURES = 3;

/** Tries so far of each waiting recording. In memory: a restart just means one early try. */
const tries = new Map<number, { count: number; nextAt: number }>();

/** A counted rep whose recording has no text yet. */
export const awaitingText = () => and(eq(takes.status, "pending"), isNull(takes.asrModel), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS));

/**
 * Turns recordings into text that speech-to-text could not handle when they were sent.
 * The grade follows from gradeHeldTakes, like any other held rep.
 */
export async function transcribeHeldTakes(db: DB, now: () => Date = () => new Date()): Promise<{ transcribed: number; remaining: number }> {
  const rows = await db.select().from(takes).where(awaitingText()).orderBy(asc(takes.createdAt));
  const waiting = new Set(rows.map((t) => t.id));
  for (const id of tries.keys()) if (!waiting.has(id)) tries.delete(id);

  let transcribed = 0;
  let failuresInARow = 0;
  const save = (id: number, values: Partial<typeof takes.$inferInsert>) =>
    // Only while it still waits: the user may have deleted it meanwhile.
    db.update(takes).set(values).where(and(eq(takes.id, id), awaitingText()));

  for (const take of rows) {
    if ((tries.get(take.id)?.nextAt ?? 0) > now().getTime()) continue;
    try {
      const audio = take.audioKey ? await getAudioStorage().get(take.audioKey) : null;
      if (!audio) {
        // Raw audio goes after 30 days, transcribed or not.
        logger.error({ takeId: take.id }, "A waiting recording is gone; its rep stays without feedback");
        await save(take.id, { gradeAttempts: MAX_HELD_ATTEMPTS, actionItem: LOST_TEXT });
        continue;
      }
      const user = await getUser(db, take.userId);
      const provider = await getASRProvider();
      const asr = await provider.transcribe(audio, take.audioMime ?? "audio/webm", {
        terms: speechTerms(user),
        cloudAllowed: cloudSpeechAllowed(user),
      });
      failuresInARow = 0;
      const durationMs = Math.min(asr.durationMs, MAX_TAKE_MS);
      const words = capWords(asr.words);
      const transcript = words.map((w) => w.word).join(" ");
      const gate = checkQuality(asr, { nonEnglishMinProb: getEnv().STT_NON_ENGLISH_MIN_PROB });
      if (!gate.ok) {
        await save(take.id, {
          transcript: transcript.slice(0, 5000),
          durationSec: durationMs / 1000,
          gradeAttempts: MAX_HELD_ATTEMPTS,
          actionItem: NOT_GRADABLE[gate.reason],
        });
        continue;
      }
      const stats = computeDeliveryStats(words, durationMs, asr.pauseWords, {
        pace: asr.hasRealTimestamps,
        pauses: asr.hasRealTimestamps && asr.pausesMeasured !== false,
      });
      await save(take.id, {
        transcript,
        durationSec: stats.durationSec,
        wpm: stats.wpm,
        fillers: stats.fillers,
        pauses: stats.pauses,
        deliveryBand: bandDelivery(stats),
        actionItem: heldActionItem(stats),
        asrModel: asr.modelVersion,
      });
      transcribed++;
    } catch (err) {
      if (err instanceof ASRBusyError) break; // people are recording right now; they go first
      const count = (tries.get(take.id)?.count ?? 0) + 1;
      tries.set(take.id, { count, nextAt: now().getTime() + Math.min(FIRST_WAIT_MS * 2 ** (count - 1), LONGEST_WAIT_MS) });
      logger.error({ err, takeId: take.id, tries: count }, "Speech-to-text failed again for a waiting recording");
      if (++failuresInARow >= STOP_AFTER_FAILURES) break;
    }
  }
  const left = await db.select({ id: takes.id }).from(takes).where(awaitingText());
  return { transcribed, remaining: left.length };
}
