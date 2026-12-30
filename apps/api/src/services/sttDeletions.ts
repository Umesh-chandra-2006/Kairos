import { asc, count, eq, lt } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { sttDeletions } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import type { DeletionLog } from "./asr/assemblyai";

/** Remembers every copy AssemblyAI holds until it confirms the deletion, so a restart forgets none. */
export function dbDeletionLog(db: DB): DeletionLog {
  return {
    async created(transcriptId) {
      await db.insert(sttDeletions).ignore().values({ transcriptId });
    },
    async deleted(transcriptId) {
      await db.delete(sttDeletions).where(eq(sttDeletions.transcriptId, transcriptId));
    },
  };
}

/** Younger ones may still be in use, and are asked for right after the rep anyway. */
const LEAVE_ALONE_MS = 10 * 60_000;
const BATCH = 50;

/** Asks again for every copy whose deletion is not confirmed. `remove` says whether it is gone. */
export async function retryDeletions(db: DB, remove: (transcriptId: string) => Promise<boolean>, now: Date = new Date()): Promise<number> {
  const rows = await db
    .select()
    .from(sttDeletions)
    .where(lt(sttDeletions.createdAt, new Date(now.getTime() - LEAVE_ALONE_MS)))
    .orderBy(asc(sttDeletions.createdAt))
    .limit(BATCH);
  let gone = 0;
  for (const row of rows) if (await remove(row.transcriptId)) gone++;
  if (rows.length > 0) logger.info({ gone, left: rows.length - gone }, "Asked AssemblyAI again to delete copies");
  return gone;
}

export async function undeletedSince(db: DB, before: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(sttDeletions).where(lt(sttDeletions.createdAt, before));
  return row?.n ?? 0;
}
