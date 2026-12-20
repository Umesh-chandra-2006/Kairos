import { and, asc, eq, lt, sql } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { lessons, takes, units } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { logEvent } from "./events.service";
import { gradeContentAndStructure, GraderUnavailableError, mergeBands } from "./grader";
import { getLLMProvider } from "./llm";
import { MAX_HELD_ATTEMPTS } from "./take.service";

/** Held takes graded per run, oldest first, so a backlog drains without using a whole day's quota at once. */
const BATCH = 10;

/**
 * Grades takes that were held because no AI grader had capacity. Stops at the
 * first sign that every model is still busy, so quota is never wasted.
 */
export async function gradeHeldTakes(db: DB, now: () => Date = () => new Date()): Promise<{ graded: number; remaining: number }> {
  const rows = await db
    .select({ take: takes, lesson: lessons, unit: units })
    .from(takes)
    .innerJoin(lessons, eq(takes.lessonId, lessons.id))
    .innerJoin(units, eq(takes.unitId, units.id))
    .where(and(eq(takes.status, "pending"), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS)))
    .orderBy(asc(takes.createdAt))
    .limit(BATCH);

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
      const grade = mergeBands(llm.grade, take.deliveryBand!, take.actionItem ?? "");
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
    .where(and(eq(takes.status, "pending"), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS)));
  return { graded, remaining: Number(left?.n ?? 0) };
}

let timer: NodeJS.Timeout | null = null;
let running = false;

/** Retries held grades every `intervalMinutes`, and once shortly after start. */
export function startHeldGradeJob(db: DB, intervalMinutes: number): void {
  if (timer) return;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const { graded, remaining } = await gradeHeldTakes(db);
      if (graded > 0 || remaining > 0) logger.info({ graded, remaining }, "Held grades run");
    } catch (err) {
      logger.error({ err }, "Held grades run failed");
    } finally {
      running = false;
    }
  };
  setTimeout(run, 30_000).unref();
  timer = setInterval(run, intervalMinutes * 60_000);
  timer.unref();
}
