import { and, asc, count, desc, eq, gte } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { events, progress, takes, type Band, type Take } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { addDaysStr, localDateStr } from "../lib/dates";
import { logger } from "../lib/logger";
import { getASRProvider } from "./asr";
import type { ASRResult } from "./asr/types";
import { getAudioStorage, newAudioKey } from "./audioStorage";
import { capWords, computeDeliveryStats, MAX_TAKE_MS } from "./delivery";
import { logEvent } from "./events.service";
import { gradeContentAndStructure, mergeGrade } from "./grader";
import { getLLMProvider } from "./llm";
import { getOrCreateProgress, pathService } from "./path.service";
import { checkQuality, type RetryReason } from "./qualityGate";
import { advanceStreak, XP_PER_REP } from "./streak";
import { getUser } from "./user.service";

export interface TakeView {
  id: number;
  lessonId: number;
  unitId: number;
  date: string;
  createdAt: string;
  durationSec: number;
  wpm: number;
  fillers: number;
  pauses: number;
  contentBand: Band;
  structureBand: Band;
  deliveryBand: Band;
  actionItem: string;
  transcript: string;
  /** False once the raw audio has been deleted (30 days) or was never stored. */
  hasAudio: boolean;
}

export type SubmitTakeResult =
  | {
      status: "graded";
      take: TakeView;
      xpAwarded: number;
      progress: { xp: number; streak: number; longestStreak: number; freezesRemaining: number };
      /** True when the client should ask the one-question grade-trust survey. */
      askSurvey: boolean;
    }
  | { status: "retry"; reason: RetryReason; message: string };

export function toTakeView(take: Take): TakeView {
  if (take.status !== "graded" || !take.contentBand || !take.structureBand || !take.deliveryBand) {
    throw new Error(`Take ${take.id} is not graded`);
  }
  return {
    id: take.id,
    lessonId: take.lessonId,
    unitId: take.unitId,
    date: take.date,
    createdAt: take.createdAt.toISOString(),
    durationSec: take.durationSec,
    wpm: take.wpm ?? 0,
    fillers: take.fillers ?? 0,
    pauses: take.pauses ?? 0,
    contentBand: take.contentBand,
    structureBand: take.structureBand,
    deliveryBand: take.deliveryBand,
    actionItem: take.actionItem ?? "",
    transcript: take.transcript,
    hasAudio: Boolean(take.audioKey) && !take.audioDeletedAt,
  };
}

/** Ask after the 3rd graded rep, then again once at least 7 days have passed since the last answer. */
async function shouldAskSurvey(db: DB, userId: number, today: string): Promise<boolean> {
  const [graded] = await db
    .select({ n: count() })
    .from(takes)
    .where(and(eq(takes.userId, userId), eq(takes.status, "graded")));
  if ((graded?.n ?? 0) < 3) return false;
  const [recent] = await db
    .select({ n: count() })
    .from(events)
    .where(and(eq(events.userId, userId), eq(events.type, "survey_answer"), gte(events.date, addDaysStr(today, -6))));
  return (recent?.n ?? 0) === 0;
}

export const takeService = {
  /**
   * The grading flow (PRD): speech-to-text with word timestamps, quality gate,
   * deterministic delivery stats, one LLM call for content and structure,
   * merge, store transcript + stats + audio.
   */
  async submit(
    db: DB,
    input: { userId: number; lessonId: number; audio: Buffer; mimeType: string },
    now: Date = new Date(),
  ): Promise<SubmitTakeResult> {
    const started = Date.now();
    const user = await getUser(db, input.userId);
    if (!user.consentAt) throw AppError.forbidden("Accept the recording consent before you record");
    const today = localDateStr(user.timezone, now);

    const { lesson, unit } = await pathService.getRecordableLesson(db, input.userId, input.lessonId, today);
    await logEvent(db, { userId: user.id, type: "record", date: today, meta: { lessonId: lesson.id, bytes: input.audio.length } });

    let asr: ASRResult;
    try {
      const provider = await getASRProvider();
      asr = await provider.transcribe(input.audio, input.mimeType);
    } catch (err) {
      logger.error({ err }, "Speech-to-text failed");
      throw AppError.graderUnavailable();
    }

    const durationMs = Math.min(asr.durationMs, MAX_TAKE_MS);
    const gate = checkQuality(asr);
    if (!gate.ok) {
      // A retry is recorded for measurement but carries no bands and keeps no audio.
      const [row] = await db
        .insert(takes)
        .values({
          userId: user.id,
          lessonId: lesson.id,
          unitId: unit.id,
          date: today,
          status: "retry",
          retryReason: gate.reason,
          transcript: asr.transcript.slice(0, 5000),
          durationSec: durationMs / 1000,
          asrModel: asr.modelVersion,
          gradeMs: Date.now() - started,
        })
        .$returningId();
      await logEvent(db, { userId: user.id, type: "retry", date: today, takeId: row!.id, meta: { reason: gate.reason } });
      return { status: "retry", reason: gate.reason, message: gate.message };
    }

    const words = capWords(asr.words);
    const transcript = words.map((w) => w.word).join(" ");
    const stats = computeDeliveryStats(words, durationMs);

    const llm = getLLMProvider();
    const { grade: llmGrade, usage } = await gradeContentAndStructure(llm, {
      unitSkill: unit.skill,
      rubric: unit.rubric,
      prompt: lesson.promptTemplate,
      transcript,
    });
    const grade = mergeGrade(llmGrade, stats);

    const audioKey = newAudioKey(user.id);
    await getAudioStorage().put(audioKey, input.audio);

    const course = unit.courseId;
    const prog = await getOrCreateProgress(db, user.id, course);
    const streak = advanceStreak(prog, today);
    const gradeMs = Date.now() - started;

    const takeId = await db
      .transaction(async (tx) => {
      const [row] = await tx
        .insert(takes)
        .values({
          userId: user.id,
          lessonId: lesson.id,
          unitId: unit.id,
          date: today,
          status: "graded",
          transcript,
          durationSec: stats.durationSec,
          wpm: stats.wpm,
          fillers: stats.fillers,
          pauses: stats.pauses,
          contentBand: grade.contentBand,
          structureBand: grade.structureBand,
          deliveryBand: grade.deliveryBand,
          actionItem: grade.actionItem,
          xpAwarded: XP_PER_REP,
          audioKey,
          audioMime: input.mimeType.slice(0, 80),
          asrModel: asr.modelVersion,
          llmModel: `${llm.name}:${llm.modelVersion}`,
          llmPromptTokens: usage?.promptTokens ?? null,
          llmCompletionTokens: usage?.completionTokens ?? null,
          llmCostUsd: usage?.costUsd ?? null,
          gradeMs,
        })
        .$returningId();
      await tx
        .update(progress)
        .set({
          xp: prog.xp + XP_PER_REP,
          streak: streak.streak,
          longestStreak: streak.longestStreak,
          freezesRemaining: streak.freezesRemaining,
          lastActiveDate: streak.lastActiveDate,
          lastFreezeRefill: streak.lastFreezeRefill,
          currentUnitId: unit.id,
        })
        .where(and(eq(progress.userId, user.id), eq(progress.courseId, course)));
      return row!.id;
      })
      .catch(async (err) => {
        // Do not leave an audio file with no take row pointing at it.
        await getAudioStorage().delete(audioKey);
        throw err;
      });

    await logEvent(db, {
      userId: user.id,
      type: "grade",
      date: today,
      takeId,
      meta: {
        lessonId: lesson.id,
        contentBand: grade.contentBand,
        structureBand: grade.structureBand,
        deliveryBand: grade.deliveryBand,
        gradeMs,
      },
    });

    const [take] = await db.select().from(takes).where(eq(takes.id, takeId));
    return {
      status: "graded",
      take: toTakeView(take!),
      xpAwarded: XP_PER_REP,
      progress: {
        xp: prog.xp + XP_PER_REP,
        streak: streak.streak,
        longestStreak: streak.longestStreak,
        freezesRemaining: streak.freezesRemaining,
      },
      askSurvey: await shouldAskSurvey(db, user.id, today),
    };
  },

  async getOwnTake(db: DB, userId: number, takeId: number): Promise<Take> {
    const [take] = await db.select().from(takes).where(and(eq(takes.id, takeId), eq(takes.userId, userId)));
    if (!take || take.status !== "graded") throw AppError.notFound("Take not found");
    return take;
  },

  async getAudio(db: DB, userId: number, takeId: number): Promise<{ data: Buffer; mimeType: string }> {
    const take = await this.getOwnTake(db, userId, takeId);
    if (!take.audioKey || take.audioDeletedAt) throw AppError.notFound("This recording has been deleted");
    const data = await getAudioStorage().get(take.audioKey);
    if (!data) throw AppError.notFound("This recording has been deleted");
    return { data, mimeType: take.audioMime ?? "audio/webm" };
  },

  /** Replay: the first and the latest graded take on the same unit, side by side. */
  async replayForUnit(db: DB, userId: number, unitId: number): Promise<{ first: TakeView | null; latest: TakeView | null }> {
    const where = and(eq(takes.userId, userId), eq(takes.unitId, unitId), eq(takes.status, "graded"));
    const [first] = await db.select().from(takes).where(where).orderBy(asc(takes.createdAt), asc(takes.id)).limit(1);
    const [latest] = await db.select().from(takes).where(where).orderBy(desc(takes.createdAt), desc(takes.id)).limit(1);
    if (!first || !latest || first.id === latest.id) {
      return { first: first ? toTakeView(first) : null, latest: null };
    }
    return { first: toTakeView(first), latest: toTakeView(latest) };
  },

  /** Records the grade-trust answer ("The grade felt fair") as an event. */
  async answerSurvey(
    db: DB,
    userId: number,
    input: { takeId: number; answer: "agree" | "neutral" | "disagree" },
    now: Date = new Date(),
  ): Promise<void> {
    const user = await getUser(db, userId);
    await this.getOwnTake(db, userId, input.takeId);
    await logEvent(db, {
      userId,
      type: "survey_answer",
      date: localDateStr(user.timezone, now),
      takeId: input.takeId,
      meta: { question: "grade_felt_fair", answer: input.answer },
    });
  },
};
