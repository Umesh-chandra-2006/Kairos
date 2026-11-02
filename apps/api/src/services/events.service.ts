import type { DB } from "@kairos/db/client";
import { events, type EventType } from "@kairos/db/schema";

export interface LogEventInput {
  userId: number;
  type: EventType;
  /** The user's local calendar date, YYYY-MM-DD. */
  date: string;
  takeId?: number | null;
  meta?: Record<string, unknown>;
}

/** Phase 0 measurement. One row per app open, recording, grade, retry, replay and survey answer. */
export async function logEvent(db: DB, input: LogEventInput): Promise<void> {
  await db.insert(events).values({
    userId: input.userId,
    type: input.type,
    date: input.date,
    takeId: input.takeId ?? null,
    meta: input.meta ?? null,
  });
}
