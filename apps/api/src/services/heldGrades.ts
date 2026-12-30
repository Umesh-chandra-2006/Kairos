import { and, asc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { lessons, takes, units, type Take } from "@kairos/db/schema";
import { logger } from "../lib/logger";
import { logEvent } from "./events.service";
import { gradeContentAndStructure, GraderUnavailableError, mergeBands } from "./grader";
import { getLLMProvider, graderAllowanceResetAt, LLM_TOTAL_BUDGET_MS } from "./llm";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";
import { transcribeHeldTakes } from "./heldRecordings";
import type { OpsAlerts } from "./opsAlerts";

/** Waiting reps graded per run of the job, oldest first. A day's backlog of 100 is gone in under an hour, before the alert calls it a failure. */
const BATCH = 20;
/** Requests at the same time: for reps just recorded, and for the job. */
const FRESH_AT_ONCE = 8;
const JOB_AT_ONCE = 4;

/**
 * When each try is due, in minutes after the take was saved. Spread over two days, so one bad
 * hour at the graders does not use up every try. Being out of capacity never counts as a try.
 */
export const HELD_TRY_MINUTES = [0, 10, 60, 6 * 60, 24 * 60, 48 * 60];

/**
 * A claim older than this belongs to a server that stopped half-way. Longer than any request may
 * take, so a second request for the same rep can never start while the first is still running.
 */
export const CLAIM_MS = LLM_TOTAL_BUDGET_MS + 60_000;
/** After this long without a grade, the apps stop promising it within minutes. */
const SOON_MS = 6 * 60_000;

function isDue(take: { heldAt: Date | null; createdAt: Date; gradeAttempts: number }, now: Date): boolean {
  const wait = HELD_TRY_MINUTES[Math.min(take.gradeAttempts, HELD_TRY_MINUTES.length - 1)]!;
  // The database rounds times to the second, so a take held just now can look a moment ahead.
  return wait === 0 || now.getTime() - (take.heldAt ?? take.createdAt).getTime() >= wait * 60_000;
}

/** True while a rep's grade can be expected within minutes; false when it has to wait longer (or is in). */
export function gradeExpectedSoon(take: Pick<Take, "status" | "asrModel" | "gradeAttempts" | "heldAt">, now: Date = new Date()): boolean {
  return (
    take.status === "pending" &&
    take.asrModel !== null &&
    take.gradeAttempts === 0 &&
    take.heldAt !== null &&
    now.getTime() - take.heldAt.getTime() < SOON_MS &&
    graderAllowanceResetAt() === null
  );
}

const awaitingGrade = () => and(eq(takes.status, "pending"), isNotNull(takes.asrModel), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS));
const unclaimed = (now: Date) => or(isNull(takes.gradingStartedAt), lt(takes.gradingStartedAt, new Date(now.getTime() - CLAIM_MS)));

/** Takes the rep for one grading request. The database decides, so of two that ask only one gets it. */
async function claim(db: DB, takeId: number, now: Date): Promise<boolean> {
  const [result] = await db
    .update(takes)
    .set({ gradingStartedAt: now })
    .where(and(eq(takes.id, takeId), awaitingGrade(), unclaimed(now)));
  return result.affectedRows > 0;
}

type Outcome = "graded" | "capacity" | "failed" | "skipped";

/** One grading request for one rep, or none when it is already being graded, graded or deleted. */
export async function gradeTake(db: DB, takeId: number, now: () => Date = () => new Date(), extraMeta: Record<string, unknown> = {}): Promise<Outcome> {
  if (!(await claim(db, takeId, now()))) return "skipped";
  try {
    const [row] = await db
      .select({ take: takes, lesson: lessons, unit: units })
      .from(takes)
      .innerJoin(lessons, eq(takes.lessonId, lessons.id))
      .innerJoin(units, eq(takes.unitId, units.id))
      .where(eq(takes.id, takeId));
    if (!row) return "skipped";
    const { take, lesson, unit } = row;
    const started = Date.now();
    const llm = await gradeContentAndStructure(getLLMProvider(), {
      unitSkill: unit.skill,
      rubric: unit.rubric,
      prompt: lesson.promptTemplate,
      transcript: take.transcript,
    });
    const llmMs = Date.now() - started;
    // The stored action item of a waiting take is its delivery instruction.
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
        llmNeurons: llm.usage?.neurons ?? null,
        llmMs,
        gradeAttempts: sql`${takes.gradeAttempts} + 1`,
        gradingStartedAt: null,
        gradedAt,
      })
      .where(and(eq(takes.id, takeId), eq(takes.status, "pending")));
    if (result.affectedRows === 0) return "skipped"; // the recording or the account was deleted meanwhile
    await logEvent(db, {
      userId: take.userId,
      type: "grade",
      date: take.date,
      takeId,
      meta: {
        lessonId: take.lessonId,
        contentBand: grade.contentBand,
        structureBand: grade.structureBand,
        deliveryBand: grade.deliveryBand,
        llmMs,
        delayMs: gradedAt.getTime() - take.createdAt.getTime(),
        ...extraMeta,
      },
    });
    return "graded";
  } catch (err) {
    const capacity = err instanceof GraderUnavailableError && err.reason === "capacity";
    if (!(err instanceof GraderUnavailableError)) logger.error({ err, takeId }, "Grading a take failed");
    // The request is over, so the next try may start. Being out of capacity is not a try.
    await db
      .update(takes)
      .set({ gradingStartedAt: null, ...(capacity ? {} : { gradeAttempts: sql`${takes.gradeAttempts} + 1` }) })
      .where(and(eq(takes.id, takeId), eq(takes.status, "pending")))
      .catch((dbErr) => logger.error({ err: dbErr, takeId }, "Could not release a take after a failed grade"));
    return capacity ? "capacity" : "failed";
  }
}

const queue: Array<() => Promise<void>> = [];
const active = new Set<Promise<void>>();

function pump(): void {
  while (active.size < FRESH_AT_ONCE && queue.length > 0) {
    const work = queue.shift()!()
      .catch((err) => logger.error({ err }, "Background grading failed"))
      .finally(() => {
        active.delete(work);
        pump();
      });
    active.add(work);
  }
}

/** Grades a rep that was just saved, without making the user wait. If it fails, the job tries again later. */
export function gradeInBackground(db: DB, takeId: number, meta: Record<string, unknown> = {}): void {
  queue.push(async () => {
    const outcome = await gradeTake(db, takeId, undefined, meta);
    if (outcome !== "capacity" && outcome !== "failed") return;
    const [take] = await db.select().from(takes).where(eq(takes.id, takeId));
    if (take?.status !== "pending") return;
    await logEvent(db, {
      userId: take.userId,
      type: "grade_held",
      date: take.date,
      takeId,
      meta: { lessonId: take.lessonId, deliveryBand: take.deliveryBand, reason: outcome, ...meta },
    });
  });
  pump();
}

/** For tests: resolves when nothing is being graded in the background. */
export async function backgroundGradingDone(): Promise<void> {
  while (active.size > 0) await Promise.all(active);
}

/** Grades takes that still wait. Stops at the first sign that no model has capacity, so quota is never wasted. */
export async function gradeHeldTakes(db: DB, now: () => Date = () => new Date()): Promise<{ graded: number; remaining: number }> {
  const waiting = await db
    .select({ id: takes.id, heldAt: takes.heldAt, createdAt: takes.createdAt, gradeAttempts: takes.gradeAttempts })
    .from(takes)
    .where(and(awaitingGrade(), unclaimed(now())))
    .orderBy(asc(takes.createdAt));
  const due = waiting.filter((t) => isDue(t, now())).slice(0, BATCH);
  let graded = 0;
  let full = false;
  const worker = async () => {
    for (let take = due.shift(); take && !full; take = due.shift()) {
      const outcome = await gradeTake(db, take.id, now, { held: true });
      if (outcome === "graded") graded++;
      if (outcome === "capacity") full = true;
    }
  };
  await Promise.all(Array.from({ length: JOB_AT_ONCE }, worker));
  const [left] = await db.select({ n: sql<number>`count(*)` }).from(takes).where(awaitingGrade());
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

/** Every `intervalMinutes`, and once shortly after start: recordings without text, waiting grades, late deletions, then the alerts. */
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
