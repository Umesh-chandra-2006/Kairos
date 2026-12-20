import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { getEnv } from "@kairos/config";
import type { DB } from "@kairos/db/client";
import { takes } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { getAudioStorage } from "./audioStorage";

/**
 * Deletes raw audio older than the retention window (30 days) and keeps the
 * transcript and stats. The file is removed first, then the row is marked, so
 * a crash in between only means the same file is "deleted" again next run.
 */
export async function deleteExpiredAudio(db: DB, now: Date = new Date()): Promise<{ deleted: number; orphans: number }> {
  const cutoff = new Date(now.getTime() - getEnv().AUDIO_RETENTION_DAYS * 86_400_000);
  const storage = getAudioStorage();
  const expired = await db
    .select({ id: takes.id, audioKey: takes.audioKey })
    .from(takes)
    .where(and(isNotNull(takes.audioKey), isNull(takes.audioDeletedAt), lt(takes.createdAt, cutoff)));

  let deleted = 0;
  for (const take of expired) {
    try {
      await storage.delete(take.audioKey!);
      await db.update(takes).set({ audioKey: null, audioDeletedAt: now }).where(eq(takes.id, take.id));
      deleted++;
    } catch (err) {
      logger.error({ err, takeId: take.id }, "Failed to delete expired audio");
    }
  }
  // Safety net: a file no take points at (say, a crash between saving the
  // audio and saving the take) still goes, one day after the window.
  const orphans = await storage.deleteOlderThan(new Date(cutoff.getTime() - 86_400_000)).catch((err) => {
    logger.error({ err }, "Failed to sweep old audio files");
    return 0;
  });
  if (deleted > 0 || orphans > 0) logger.info({ deleted, orphans }, "Deleted expired raw audio");
  return { deleted, orphans };
}

const SIX_HOURS_MS = 6 * 3_600_000;

/** Runs the deletion at startup and every 6 hours. Returns a stop function. */
export function startAudioRetentionJob(db: DB): () => void {
  const run = () => {
    deleteExpiredAudio(db).catch((err) => logger.error({ err }, "Audio retention job failed"));
  };
  run();
  const timer = setInterval(run, SIX_HOURS_MS);
  timer.unref();
  return () => clearInterval(timer);
}
