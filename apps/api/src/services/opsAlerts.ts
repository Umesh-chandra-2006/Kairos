import { and, eq, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { takes } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";
import { awaitingText } from "./heldRecordings";
import { undeletedSince } from "./sttDeletions";

const HOUR_MS = 60 * 60_000;
/** While something stays broken, say so again only this often. */
export const REPEAT_ALERT_MS = 6 * HOUR_MS;
const DELETION_LATE_MS = 24 * HOUR_MS;

export type SendAlert = (text: string) => Promise<void>;

/** Posts plain text to a push service such as ntfy.sh. Counts and times only: never a name, an email or what someone said. */
export function postAlert(url: string): SendAlert {
  return async (text) => {
    const res = await fetch(url, { method: "POST", body: text, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`alert service answered HTTP ${res.status}`);
  };
}

/** One message when a problem starts, a reminder while it lasts, one when it is over. */
class Problem {
  private lastSentAt: number | null = null;

  constructor(private readonly send: SendAlert) {}

  async update(text: string | null, over: string, now: number): Promise<void> {
    if (text === null) {
      if (this.lastSentAt === null) return;
      await this.send(over);
      this.lastSentAt = null;
      return;
    }
    if (this.lastSentAt !== null && now - this.lastSentAt < REPEAT_ALERT_MS) return;
    await this.send(text);
    this.lastSentAt = now;
    logger.warn({ text }, "Alert sent");
  }
}

const reps = (n: number) => `${n} ${n === 1 ? "rep" : "reps"}`;

/** "5:31 am IST" */
function indiaTime(ms: number): string {
  const time = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(ms);
  return `${time.replace(/\s/g, " ").toLowerCase()} IST`;
}

function howLong(minutes: number): string {
  return minutes >= 120 ? `${Math.floor(minutes / 60)} hours` : `${minutes} minutes`;
}

/**
 * Tells the person who runs Kairos what users should not be the first to notice.
 * A message that could not be sent is tried again on the next check.
 */
export class OpsAlerts {
  private readonly grades: Problem;
  private readonly recordings: Problem;
  private readonly deletions: Problem;
  /** The latest time at which a used-up daily allowance comes back, and whether that was told. */
  private allowance: { resetAt: number; told: boolean } | null = null;

  constructor(
    private readonly db: DB,
    private readonly send: SendAlert,
    private readonly afterMinutes: number,
    /** When the graders' free allowance comes back (epoch ms), or null when it is not used up. */
    private readonly allowanceResetAt: () => number | null = () => null,
  ) {
    this.grades = new Problem(send);
    this.recordings = new Problem(send);
    this.deletions = new Problem(send);
  }

  private async waiting(which: SQL | undefined): Promise<{ count: number; oldest: number | null }> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)`, oldest: sql<number | null>`unix_timestamp(min(${takes.heldAt}))` })
      .from(takes)
      .where(which);
    return { count: Number(row?.count ?? 0), oldest: row?.oldest == null ? null : Number(row.oldest) * 1000 };
  }

  async check(at: Date = new Date()): Promise<void> {
    const now = at.getTime();
    // One that cannot be sent must not stop the others.
    const results = await Promise.allSettled([this.checkGrades(now), this.checkRecordings(now), this.checkDeletions(now)]);
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  }

  private async checkGrades(now: number): Promise<void> {
    const awaitingGrade = and(eq(takes.status, "pending"), isNotNull(takes.asrModel), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS));
    const resetAt = this.allowanceResetAt();
    if (resetAt !== null && resetAt > now) {
      if (!this.allowance || this.allowance.resetAt <= now) this.allowance = { resetAt, told: false };
      if (this.allowance.told) return;
      const { count } = await this.waiting(awaitingGrade);
      if (count === 0) return;
      await this.send(
        `Kairos: today's free grading allowance is used up. ${reps(count)} waiting for a grade so far. ` +
          `Grading starts again at ${indiaTime(resetAt)}. This is expected; nothing to do.`,
      );
      this.allowance.told = true;
      return;
    }
    const limitMs = this.afterMinutes * 60_000;
    // Reps held by a used-up day are old when it ends: give the queue its time before calling it a failure.
    if (this.allowance && now - this.allowance.resetAt < limitMs) return;
    const { count, oldest } = await this.waiting(and(awaitingGrade, lt(takes.heldAt, new Date(now - limitMs))));
    await this.grades.update(
      count === 0
        ? null
        : `Kairos: ${reps(count)} waited over ${this.afterMinutes} minutes for a grade, the oldest for ${howLong(Math.floor((now - (oldest ?? now)) / 60_000))}. ` +
            "The AI grader is failing. Run the daily report to see more.",
      "Kairos: no grades are waiting too long any more.",
      now,
    );
  }

  private async checkRecordings(now: number): Promise<void> {
    const { count } = await this.waiting(and(awaitingText(), lt(takes.heldAt, new Date(now - this.afterMinutes * 60_000))));
    await this.recordings.update(
      count === 0
        ? null
        : `Kairos: ${reps(count)} waited over ${this.afterMinutes} minutes for speech-to-text. AssemblyAI and the server's own model are both failing. ` +
            "Check the AssemblyAI credit and the server log. The recordings are safe.",
      "Kairos: no recordings are waiting for speech-to-text any more.",
      now,
    );
  }

  private async checkDeletions(now: number): Promise<void> {
    const count = await undeletedSince(this.db, new Date(now - DELETION_LATE_MS));
    await this.deletions.update(
      count === 0
        ? null
        : `Kairos: AssemblyAI has not confirmed deleting ${count} ${count === 1 ? "transcript" : "transcripts"} after 24 hours. ` +
            "Kairos keeps trying. The ids are in the table stt_deletions.",
      "Kairos: AssemblyAI has now confirmed every late deletion.",
      now,
    );
  }
}
