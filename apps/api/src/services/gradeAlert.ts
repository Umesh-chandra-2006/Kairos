import { and, eq, lt, sql } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { takes } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";

/** While grades keep waiting, say so again only this often. */
export const REPEAT_ALERT_MS = 6 * 60 * 60_000;

export type SendAlert = (text: string) => Promise<void>;

/** Posts plain text to a push service such as ntfy.sh. Counts only: never a name, an email or what someone said. */
export function postAlert(url: string): SendAlert {
  return async (text) => {
    const res = await fetch(url, { method: "POST", body: text, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`alert service answered HTTP ${res.status}`);
  };
}

async function waitingSince(db: DB, before: Date): Promise<{ count: number; oldest: Date | null }> {
  const [row] = await db
    .select({ count: sql<number>`count(*)`, oldest: sql<number | null>`unix_timestamp(min(${takes.heldAt}))` })
    .from(takes)
    .where(and(eq(takes.status, "pending"), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS), lt(takes.heldAt, before)));
  const oldest = row?.oldest == null ? null : new Date(Number(row.oldest) * 1000);
  return { count: Number(row?.count ?? 0), oldest };
}

/**
 * Tells the person who runs Kairos when grades have waited too long, so users are not the
 * first to notice. One message when it starts, a reminder every 6 hours, one when it is over.
 * A message that could not be sent is tried again on the next check.
 */
export class GradeAlert {
  private lastSentAt: number | null = null;

  constructor(
    private readonly db: DB,
    private readonly send: SendAlert,
    private readonly afterMinutes: number,
  ) {}

  async check(now: Date = new Date()): Promise<void> {
    const { count, oldest } = await waitingSince(this.db, new Date(now.getTime() - this.afterMinutes * 60_000));
    if (count === 0) {
      if (this.lastSentAt === null) return;
      await this.send("Kairos: no grades are waiting too long any more.");
      this.lastSentAt = null;
      return;
    }
    if (this.lastSentAt !== null && now.getTime() - this.lastSentAt < REPEAT_ALERT_MS) return;
    const minutes = oldest ? Math.floor((now.getTime() - oldest.getTime()) / 60_000) : this.afterMinutes;
    const wait = minutes >= 120 ? `${Math.floor(minutes / 60)} hours` : `${minutes} minutes`;
    await this.send(
      `Kairos: ${count} ${count === 1 ? "grade has" : "grades have"} waited over ${this.afterMinutes} minutes, the oldest for ${wait}. ` +
        "The AI grader is failing or its daily limit is used up. Run the daily report to see which.",
    );
    this.lastSentAt = now.getTime();
    logger.warn({ count, oldestMinutes: minutes }, "Alert sent: grades are waiting");
  }
}
