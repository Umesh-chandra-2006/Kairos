import { and, asc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { lessons, takes, units } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { logEvent } from "./events.service";
import { gradeContentAndStructure, GraderUnavailableError, mergeBands } from "./grader";
import { getLLMProvider } from "./llm";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";
import { transcribeHeldTakes } from "./heldRecordings";
import type { OpsAlerts } from "./opsAlerts";

/** Held takes graded per run, oldest first. A day's backlog of 100 is gone in under an hour, before the alert calls it a failure. */
const BATCH = 20;

/**
 * When each try is due, in minutes after the take was held. Spread over two days, so one bad
 * hour at the graders does not use up every try. Being out of capacity never counts as a try.
 */
export const HELD_TRY_MINUTES = [0, 10, 60, 6 * 60, 24 * 60, 48 * 60];

function isDue(take: { heldAt: Date | null; createdAt: Date; gradeAttempts: number }, now: Date): boolean {
  const wait = HELD_TRY_MINUTES[Math.min(take.gradeAttempts, HELD_TRY_MINUTES.length - 1)]!;
  // The database rounds times to the second, so a take held just now can look a moment ahead.
  return wait === 0 || now.getTime() - (take.heldAt ?? take.createdAt).getTime() >= wait * 60_000;
}

/**
 * Grades takes that were held because no AI grader had capacity. Stops at the
 * first sign that every model is still busy, so quota is never wasted.
 */
export async function gradeHeldTakes(db: DB, now: () => Date = () => new Date()): Promise<{ graded: number; remaining: number }> {
  const waiting = await db
    .select({ id: takes.id, heldAt: takes.heldAt, createdAt: takes.createdAt, gradeAttempts: takes.gradeAttempts })
    .from(takes)
    .where(and(eq(takes.status, "pending"), isNotNull(takes.asrModel), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS)))
    .orderBy(asc(takes.createdAt));
  const due = waiting.filter((t) => isDue(t, now())).slice(0, BATCH);
  if (due.length === 0) return { graded: 0, remaining: waiting.length };
  const rows = await db
    .select({ take: takes, lesson: lessons, unit: units })
    .from(takes)
    .innerJoin(lessons, eq(takes.lessonId, lessons.id))
    .innerJoin(units, eq(takes.unitId, units.id))
    .where(
      inArray(
        takes.id,
        due.map((t) => t.id),
      ),
    )
    .orderBy(asc(takes.createdAt));

  let graded = 0;
  for (const { take, lesson, unit } of rows) {
    try {
      const llm = await gradeContentAndStructure(getLLMProvider(), {
        unitSkill: unit.skill,
        rubric: unit.rubric,
        prompt: lesson.promptTemplate,
        transcript: take.transcript,
      });
      // The stored action item of a held take is its delivery instruction.
      const grade = mergeBands(llm.grade, take.deliveryBand, take.actionItem ?? "");
      const gradedAt = now();
      const [result] = await db
        .update(takes)
        .set({
          status: "graded",
          contentBand: grade.contentBand,
          structureBand: grade.structureBand,
          actionItem: grade.actionItem,
          llmModel: llm.model.slice(0, 160),
          llmPromptTokens: llm.usage?.promptTokens ?? null,
          llmCompletionTokens: llm.usage?.completionTokens ?? null,
          llmCostUsd: llm.usage?.costUsd ?? null,
          gradeAttempts: sql`${takes.gradeAttempts} + 1`,
          gradedAt,
        })
        .where(and(eq(takes.id, take.id), eq(takes.status, "pending")));
      if (result.affectedRows === 0) continue; // graded meanwhile, or the account was deleted
      graded++;
      await logEvent(db, {
        userId: take.userId,
        type: "grade",
        date: take.date,
        takeId: take.id,
        meta: {
          lessonId: take.lessonId,
          contentBand: grade.contentBand,
          structureBand: grade.structureBand,
          deliveryBand: grade.deliveryBand,
          held: true,
          delayMs: gradedAt.getTime() - take.createdAt.getTime(),
        },
      });
    } catch (err) {
      if (!(err instanceof GraderUnavailableError)) {
        logger.error({ err, takeId: take.id }, "Grading a held take failed");
        continue;
      }
      if (err.reason === "capacity") break; // every model is still busy: try again next run
      await db
        .update(takes)
        .set({ gradeAttempts: sql`${takes.gradeAttempts} + 1` })
        .where(eq(takes.id, take.id));
    }
  }
  const [left] = await db
    .select({ n: sql<number>`count(*)` })
    .from(takes)
    .where(and(eq(takes.status, "pending"), isNotNull(takes.asrModel), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS)));
  return { graded, remaining: Number(left?.n ?? 0) };
}

let timer: NodeJS.Timeout | null = null;
let running = false;

export interface HeldJobOptions {
  intervalMinutes: number;
  alerts?: OpsAlerts | null;
  /** Asks AssemblyAI again to delete copies it has not confirmed deleting. */
  retryDeletions?: () => Promise<unknown>;
}

/** Every `intervalMinutes`, and once shortly after start: recordings without text, held grades, late deletions, then the alerts. */
export function startHeldJob(db: DB, options: HeldJobOptions): void {
  if (timer) return;
  const step = async (what: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      logger.error({ err }, `${what} failed`);
    }
  };
  const run = async () => {
    if (running) return;
    running = true;
    await step("Transcribing waiting recordings", async () => {
      const { transcribed, remaining } = await transcribeHeldTakes(db);
      if (transcribed > 0 || remaining > 0) logger.info({ transcribed, remaining }, "Waiting recordings run");
    });
    await step("Held grades run", async () => {
      const { graded, remaining } = await gradeHeldTakes(db);
      if (graded > 0 || remaining > 0) logger.info({ graded, remaining }, "Held grades run");
    });
    await step("Retrying deletions at AssemblyAI", async () => options.retryDeletions?.());
    await step("Sending alerts", async () => options.alerts?.check());
    running = false;
  };
  setTimeout(run, 30_000).unref();
  timer = setInterval(run, options.intervalMinutes * 60_000);
  timer.unref();
}
