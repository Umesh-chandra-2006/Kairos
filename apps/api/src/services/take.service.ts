import { and, asc, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { getEnv } from "@kairos/config";
import type { DB } from "@kairos/db/client";
import { events, lessons, progress, takes, units, type Band, type Take, type TakeStatus } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { addDaysStr, localDateStr } from "../lib/dates";
import { logger } from "../lib/logger";
import { ASRBusyError, getASRProvider } from "./asr";
import type { ASRResult } from "./asr/types";
import { getAudioStorage, newAudioKey } from "./audioStorage";
import { bandDelivery, capWords, computeDeliveryStats, MAX_TAKE_MS } from "./delivery";
import { logEvent } from "./events.service";
import { gradeContentAndStructure, GraderUnavailableError, heldActionItem, mergeGrade, type LLMGrade } from "./grader";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";
import { RECORDING_HELD_TEXT } from "./heldRecordings";
import { getLLMProvider } from "./llm";
import type { LLMUsage } from "./llm/types";
import { getOrCreateProgress, pathService } from "./path.service";
import { checkQuality, RETRY_MESSAGES, RETRY_REASONS, type RetryReason } from "./qualityGate";
import { computeSkillMap, type SkillMap } from "./skills";
import { streakFromDates, visibleStreak, XP_PER_REP } from "./streak";
import { cloudSpeechAllowed, getUser, speechTerms } from "./user.service";

export interface TakeView {
  id: number;
  lessonId: number;
  unitId: number;
  date: string;
  createdAt: string;
  /**
   * "pending": the rep counted and delivery is measured, but content and
   * structure are still waiting for an AI grader; their bands are null until then.
   * "ungraded": every try at grading them failed, so they stay null. The rep still counts.
   */
  status: "graded" | "pending" | "ungraded";
  durationSec: number;
  /** Null: not measured. */
  wpm: number | null;
  fillers: number;
  /** Null: not measured. */
  pauses: number | null;
  contentBand: Band | null;
  structureBand: Band | null;
  deliveryBand: Band | null;
  actionItem: string;
  transcript: string;
  /** False: speech-to-text has not worked on this recording, so nothing is measured (yet, while "pending"). */
  transcribed: boolean;
  /** False once the raw audio has been deleted (30 days) or was never stored. */
  hasAudio: boolean;
}

export interface ProgressView {
  xp: number;
  streak: number;
  longestStreak: number;
  freezesRemaining: number;
}

export type SubmitTakeResult =
  | {
      /** graded: all three bands are in. held: the rep counted; content and structure come later. */
      status: "graded" | "held";
      take: TakeView;
      xpAwarded: number;
      progress: ProgressView;
      /** True when the client should ask the one-question grade-trust survey. */
      askSurvey: boolean;
    }
  | { status: "retry"; reason: RetryReason; message: string };

/** A rep in the history list, with the question it answered. */
export interface TakeHistoryItem extends TakeView {
  prompt: string;
  unitSkill: string;
}

/** The Progress tab: when the user practised and where each skill stands. */
export interface ProgressOverview {
  /** Local dates with a rep that counted, oldest first, for the last HEATMAP_DAYS days. */
  activeDates: string[];
  today: string;
  /** Every rep that counted, tries of the same lesson included. */
  totalReps: number;
  skills: SkillMap;
}

export const HISTORY_PAGE_MAX = 50;
/** 18 weeks. */
export const HEATMAP_DAYS = 126;
const COUNTED: TakeStatus[] = ["graded", "pending"];


export function toTakeView(take: Take): TakeView {
  if (take.status !== "graded" && take.status !== "pending") {
    throw new Error(`Take ${take.id} has no grade`);
  }
  const graded = take.status === "graded" && take.contentBand && take.structureBand;
  return {
    id: take.id,
    lessonId: take.lessonId,
    unitId: take.unitId,
    date: take.date,
    createdAt: take.createdAt.toISOString(),
    status: graded ? "graded" : take.gradeAttempts >= MAX_HELD_ATTEMPTS ? "ungraded" : "pending",
    durationSec: take.durationSec,
    wpm: take.wpm,
    fillers: take.fillers ?? 0,
    pauses: take.pauses,
    contentBand: graded ? take.contentBand : null,
    structureBand: graded ? take.structureBand : null,
    deliveryBand: take.deliveryBand,
    actionItem: take.actionItem ?? "",
    transcript: take.transcript,
    transcribed: take.asrModel !== null,
    hasAudio: Boolean(take.audioKey) && !take.audioDeletedAt,
  };
}

function isDuplicateKey(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    if ((e as { code?: unknown }).code === "ER_DUP_ENTRY") return true;
  }
  return false;
}

async function progressView(db: DB, userId: number, courseId: number, today: string): Promise<ProgressView> {
  const prog = await getOrCreateProgress(db, userId, courseId);
  return { xp: prog.xp, longestStreak: prog.longestStreak, ...visibleStreak(prog, today) };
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

/** The answer for an upload that was already processed (the same recording sent again). */
async function resultForExisting(db: DB, take: Take, courseId: number, now: Date): Promise<SubmitTakeResult> {
  // Final, not "try later": the device then drops its copy too.
  if (take.deletedAt) throw AppError.notFound("You deleted this recording");
  if (take.status === "retry") {
    const reason = (RETRY_REASONS as readonly string[]).includes(take.retryReason ?? "")
      ? (take.retryReason as RetryReason)
      : "no_timestamps";
    return { status: "retry", reason, message: RETRY_MESSAGES[reason] };
  }
  const view = toTakeView(take);
  return {
    status: view.status === "graded" ? "graded" : "held",
    take: view,
    xpAwarded: take.xpAwarded,
    progress: await progressView(db, take.userId, courseId, localDateStr((await getUser(db, take.userId)).timezone, now)),
    askSurvey: false,
  };
}

/** Uploads being processed right now, so a resend waits for the first instead of grading twice. */
const inFlight = new Map<string, Promise<SubmitTakeResult>>();

export interface SubmitInput {
  userId: number;
  lessonId: number;
  audio: Buffer;
  mimeType: string;
  /** The client's id for this recording (Idempotency-Key header). */
  clientKey?: string;
  /**
   * How long ago the recording was finished, in seconds, by the phone's own count (Recording-Age
   * header). An age, not a time: a phone with a wrong clock still gets the right day, and no
   * recording can come from the future.
   */
  ageSeconds?: number;
}

/** A rep sent late counts for the day it was spoken, up to this long after. */
export const MAX_LATE_SECONDS = 3 * 86_400;

/** The local date the recording was made on. Too old to be true counts as today. */
export function recordingDate(timezone: string, ageSeconds: number | undefined, now: Date): string {
  const age = ageSeconds !== undefined && ageSeconds > 0 && ageSeconds <= MAX_LATE_SECONDS ? ageSeconds : 0;
  return localDateStr(timezone, new Date(now.getTime() - age * 1000));
}

async function findByClientKey(db: DB, userId: number, clientKey: string): Promise<Take | undefined> {
  const [take] = await db
    .select()
    .from(takes)
    .where(and(eq(takes.userId, userId), eq(takes.clientKey, clientKey)));
  return take;
}

async function submitNew(db: DB, input: SubmitInput, now: Date): Promise<SubmitTakeResult> {
  const started = Date.now();
  const env = getEnv();
  const user = await getUser(db, input.userId);
  if (!user.consentAt) throw AppError.forbidden("Accept the recording consent before you record");
  const today = localDateStr(user.timezone, now);
  const repDate = recordingDate(user.timezone, input.ageSeconds, now);

  const [todays] = await db
    .select({ n: count() })
    .from(takes)
    .where(and(eq(takes.userId, user.id), eq(takes.date, repDate)));
  if ((todays?.n ?? 0) >= env.MAX_TAKES_PER_DAY) {
    throw new AppError(
      429,
      "rate_limited",
      `That's ${env.MAX_TAKES_PER_DAY} recordings today, the daily maximum. Come back tomorrow for your next rep.`,
    );
  }

  const { lesson, unit } = await pathService.getRecordableLesson(db, input.userId, input.lessonId, repDate);
  await logEvent(db, { userId: user.id, type: "record", date: repDate, meta: { lessonId: lesson.id, bytes: input.audio.length, ...(repDate === today ? {} : { sentOn: today }) } });

  const courseId = unit.courseId;
  /** Saves the audio and a rep that counts: XP and streak now, whatever is still to come. Null when this recording was already saved. */
  const countRep = async (values: Partial<typeof takes.$inferInsert> & Pick<typeof takes.$inferInsert, "status" | "transcript" | "durationSec">): Promise<number | null> => {
    const audioKey = newAudioKey(user.id);
    await getAudioStorage().put(audioKey, input.audio);
    await getOrCreateProgress(db, user.id, courseId);
    try {
      return await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(takes)
          .values({
            ...values,
            userId: user.id,
            lessonId: lesson.id,
            unitId: unit.id,
            date: repDate,
            xpAwarded: XP_PER_REP,
            audioKey,
            audioMime: input.mimeType.slice(0, 80),
            gradeMs: Date.now() - started,
            clientKey: input.clientKey ?? null,
          })
          .$returningId();
        const days = await tx
          .selectDistinct({ date: takes.date })
          .from(takes)
          .innerJoin(units, eq(takes.unitId, units.id))
          .where(and(eq(takes.userId, user.id), eq(units.courseId, courseId), inArray(takes.status, COUNTED)));
        const streak = streakFromDates(days.map((d) => d.date));
        await tx
          .update(progress)
          .set({
            xp: sql`${progress.xp} + ${XP_PER_REP}`,
            streak: streak.streak,
            longestStreak: streak.longestStreak,
            freezesRemaining: streak.freezesRemaining,
            lastActiveDate: streak.lastActiveDate,
            lastFreezeRefill: streak.lastFreezeRefill,
            currentUnitId: unit.id,
          })
          .where(and(eq(progress.userId, user.id), eq(progress.courseId, courseId)));
        return row!.id;
      });
    } catch (err) {
      // Do not leave an audio file with no take row pointing at it.
      await getAudioStorage().delete(audioKey);
      if (input.clientKey && isDuplicateKey(err)) return null;
      throw err;
    }
  };
  const alreadySaved = async (): Promise<SubmitTakeResult> => {
    const existing = input.clientKey ? await findByClientKey(db, user.id, input.clientKey) : undefined;
    if (!existing) throw new Error("A recording was refused as a duplicate, but the first one is missing");
    return resultForExisting(db, existing, courseId, now);
  };

  let asr: ASRResult;
  const sttStarted = Date.now();
  try {
    const provider = await getASRProvider();
    asr = await provider.transcribe(input.audio, input.mimeType, {
      terms: speechTerms(user),
      cloudAllowed: cloudSpeechAllowed(user),
    });
  } catch (err) {
    const busy = err instanceof ASRBusyError;
    if (busy) logger.warn({ waiting: err.waiting }, "Speech-to-text busy; the recording waits");
    else logger.error({ err }, "Speech-to-text failed; the recording waits");
    // Whatever went wrong, nobody records twice: the rep counts now and the text comes later (heldRecordings.ts).
    const takeId = await countRep({ status: "pending", transcript: "", durationSec: 0, actionItem: RECORDING_HELD_TEXT, heldAt: now });
    if (takeId === null) return alreadySaved();
    const reason = busy ? "busy" : "error";
    await logEvent(db, { userId: user.id, type: "stt_failed", date: repDate, takeId, meta: { lessonId: lesson.id, reason } });
    await logEvent(db, { userId: user.id, type: "grade_held", date: repDate, takeId, meta: { lessonId: lesson.id, reason: "speech_to_text" } });
    const [take] = await db.select().from(takes).where(eq(takes.id, takeId));
    return {
      status: "held",
      take: toTakeView(take!),
      xpAwarded: XP_PER_REP,
      progress: await progressView(db, user.id, courseId, today),
      askSurvey: false,
    };
  }

  const sttMs = Date.now() - sttStarted;
  // Kept on the events, to tune STT_NON_ENGLISH_MIN_PROB on real answers.
  const heard = { language: asr.language, languageProbability: asr.languageProbability ?? null, sttMs };
  const durationMs = Math.min(asr.durationMs, MAX_TAKE_MS);
  const gate = checkQuality(asr, { nonEnglishMinProb: env.STT_NON_ENGLISH_MIN_PROB });
  if (!gate.ok) {
    // A retry is recorded for measurement but carries no bands and keeps no audio.
    let takeId: number;
    try {
      const [row] = await db
        .insert(takes)
        .values({
          userId: user.id,
          lessonId: lesson.id,
          unitId: unit.id,
          date: repDate,
          status: "retry",
          retryReason: gate.reason,
          transcript: asr.transcript.slice(0, 5000),
          durationSec: durationMs / 1000,
          asrModel: asr.modelVersion,
          gradeMs: Date.now() - started,
          clientKey: input.clientKey ?? null,
        })
        .$returningId();
      takeId = row!.id;
    } catch (err) {
      if (input.clientKey && isDuplicateKey(err)) {
        const existing = await findByClientKey(db, user.id, input.clientKey);
        if (existing) return resultForExisting(db, existing, unit.courseId, now);
      }
      throw err;
    }
    await logEvent(db, { userId: user.id, type: "retry", date: repDate, takeId, meta: { reason: gate.reason, ...heard } });
    return { status: "retry", reason: gate.reason, message: gate.message };
  }

  const words = capWords(asr.words);
  const transcript = words.map((w) => w.word).join(" ");
  const stats = computeDeliveryStats(words, durationMs, asr.pauseWords, {
    pace: asr.hasRealTimestamps,
    pauses: asr.hasRealTimestamps && asr.pausesMeasured !== false,
  });

  // Content and structure. When no free model can answer, the take is held:
  // the rep counts now, delivery is shown now, and the rest follows later.
  let llm: { grade: LLMGrade; usage: LLMUsage | null; model: string } | null = null;
  let heldReason: "capacity" | "failed" | null = null;
  try {
    llm = await gradeContentAndStructure(getLLMProvider(), {
      unitSkill: unit.skill,
      rubric: unit.rubric,
      prompt: lesson.promptTemplate,
      transcript,
    });
  } catch (err) {
    if (!(err instanceof GraderUnavailableError)) throw err;
    heldReason = err.reason;
  }
  const grade = llm ? mergeGrade(llm.grade, stats) : null;

  const gradeMs = Date.now() - started;
  const takeId = await countRep({
    status: grade ? "graded" : "pending",
    transcript,
    durationSec: stats.durationSec,
    wpm: stats.wpm,
    fillers: stats.fillers,
    pauses: stats.pauses,
    contentBand: grade?.contentBand ?? null,
    structureBand: grade?.structureBand ?? null,
    deliveryBand: grade?.deliveryBand ?? bandDelivery(stats),
    actionItem: grade?.actionItem ?? heldActionItem(stats),
    asrModel: asr.modelVersion,
    llmModel: llm?.model.slice(0, 160) ?? null,
    llmPromptTokens: llm?.usage?.promptTokens ?? null,
    llmCompletionTokens: llm?.usage?.completionTokens ?? null,
    llmCostUsd: llm?.usage?.costUsd ?? null,
    gradeAttempts: heldReason === "failed" ? 1 : 0,
    gradedAt: grade ? now : null,
    heldAt: grade ? null : now,
  });
  if (takeId === null) return alreadySaved();

  if (grade) {
    await logEvent(db, {
      userId: user.id,
      type: "grade",
      date: repDate,
      takeId,
      meta: {
        lessonId: lesson.id,
        contentBand: grade.contentBand,
        structureBand: grade.structureBand,
        deliveryBand: grade.deliveryBand,
        gradeMs,
        ...heard,
      },
    });
  } else {
    await logEvent(db, {
      userId: user.id,
      type: "grade_held",
      date: repDate,
      takeId,
      meta: { lessonId: lesson.id, deliveryBand: bandDelivery(stats), reason: heldReason, gradeMs, ...heard },
    });
  }

  const [take] = await db.select().from(takes).where(eq(takes.id, takeId));
  return {
    status: grade ? "graded" : "held",
    take: toTakeView(take!),
    xpAwarded: XP_PER_REP,
    progress: await progressView(db, user.id, courseId, today),
    askSurvey: grade ? await shouldAskSurvey(db, user.id, today) : false,
  };
}

/** Whether a recording has arrived: the phone may have been closed before it heard the answer. */
export type SentState = { state: "none" } | { state: "grading" } | { state: "deleted" } | { state: "done"; result: SubmitTakeResult };

export const takeService = {
  async sent(db: DB, userId: number, clientKey: string, now: Date = new Date()): Promise<SentState> {
    if (inFlight.has(`${userId}:${clientKey}`)) return { state: "grading" };
    const take = await findByClientKey(db, userId, clientKey);
    if (!take) return { state: "none" };
    if (take.deletedAt) return { state: "deleted" };
    const { unit } = await pathService.getLessonWithUnit(db, take.lessonId);
    return { state: "done", result: await resultForExisting(db, take, unit.courseId, now) };
  },

  /**
   * The grading flow (PRD): speech-to-text with word timestamps, quality gate,
   * deterministic delivery stats, one LLM grading request for content and
   * structure, merge, store transcript + stats + audio. With a client key, the
   * same recording sent twice gives the same take and is graded once.
   */
  async submit(db: DB, input: SubmitInput, now: Date = new Date()): Promise<SubmitTakeResult> {
    if (!input.clientKey) return submitNew(db, input, now);

    const key = `${input.userId}:${input.clientKey}`;
    const running = inFlight.get(key);
    if (running) return running;
    // Registered before any await, so a resend arriving meanwhile joins this one.
    const promise = (async () => {
      const existing = await findByClientKey(db, input.userId, input.clientKey!);
      if (existing) {
        const { unit } = await pathService.getLessonWithUnit(db, existing.lessonId);
        return resultForExisting(db, existing, unit.courseId, now);
      }
      return submitNew(db, input, now);
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  },

  /** A graded or held take of this user, unless they deleted it. */
  async getOwnTake(db: DB, userId: number, takeId: number): Promise<Take> {
    const [take] = await db.select().from(takes).where(and(eq(takes.id, takeId), eq(takes.userId, userId)));
    if (!take || take.deletedAt || (take.status !== "graded" && take.status !== "pending")) throw AppError.notFound("Take not found");
    return take;
  },

  /**
   * Deletes one recording of this user: the audio, the transcript, the stats and the grade. What stays
   * is a blank row, so the streak, XP, lesson and metrics still count the day. The file goes first: if
   * that fails nothing has changed, and if the database fails the user can simply try again.
   */
  async deleteOwnTake(db: DB, userId: number, takeId: number, now: Date = new Date()): Promise<void> {
    const take = await this.getOwnTake(db, userId, takeId);
    if (take.audioKey) await getAudioStorage().delete(take.audioKey);
    await db.transaction(async (tx) => {
      await tx
        .update(takes)
        .set({
          status: "graded", // a held one must not be sent to a grader any more
          transcript: "",
          durationSec: 0,
          wpm: null,
          fillers: null,
          pauses: null,
          contentBand: null,
          structureBand: null,
          deliveryBand: null,
          actionItem: null,
          audioKey: null,
          audioMime: null,
          audioDeletedAt: take.audioDeletedAt ?? now,
          asrModel: null,
          llmModel: null,
          llmPromptTokens: null,
          llmCompletionTokens: null,
          llmCostUsd: null,
          gradeMs: null,
          gradedAt: null,
          heldAt: null,
          deletedAt: now,
        })
        .where(and(eq(takes.id, takeId), eq(takes.userId, userId)));
      // These events hold a copy of the bands.
      await tx
        .update(events)
        .set({ meta: null })
        .where(and(eq(events.userId, userId), eq(events.takeId, takeId), inArray(events.type, ["grade", "grade_held"])));
    });
  },

  /** Reps that counted, newest first. Page with `before` = the last id of the previous page. */
  async history(
    db: DB,
    userId: number,
    opts: { limit: number; before?: number },
  ): Promise<{ takes: TakeHistoryItem[]; nextBefore: number | null }> {
    const rows = await db
      .select({ take: takes, prompt: lessons.promptTemplate, unitSkill: units.skill })
      .from(takes)
      .innerJoin(lessons, eq(takes.lessonId, lessons.id))
      .innerJoin(units, eq(takes.unitId, units.id))
      .where(and(eq(takes.userId, userId), inArray(takes.status, COUNTED), isNull(takes.deletedAt), opts.before ? lt(takes.id, opts.before) : undefined))
      .orderBy(desc(takes.id))
      .limit(opts.limit + 1);
    const page = rows.slice(0, opts.limit);
    return {
      takes: page.map((r) => ({ ...toTakeView(r.take), prompt: r.prompt, unitSkill: r.unitSkill })),
      nextBefore: rows.length > opts.limit ? page.at(-1)!.take.id : null,
    };
  },

  async overview(db: DB, userId: number, now: Date = new Date()): Promise<ProgressOverview> {
    const user = await getUser(db, userId);
    const today = localDateStr(user.timezone, now);
    const rows = await db
      .select({
        date: takes.date,
        deliveryBand: takes.deliveryBand,
        structureBand: takes.structureBand,
        contentBand: takes.contentBand,
      })
      .from(takes)
      .where(and(eq(takes.userId, userId), inArray(takes.status, COUNTED)))
      .orderBy(asc(takes.createdAt), asc(takes.id));
    const since = addDaysStr(today, -(HEATMAP_DAYS - 1));
    return {
      activeDates: [...new Set(rows.map((r) => r.date).filter((d) => d >= since))].sort(),
      today,
      totalReps: rows.length,
      skills: computeSkillMap(rows),
    };
  },

  async getAudio(db: DB, userId: number, takeId: number): Promise<{ data: Buffer; mimeType: string }> {
    const take = await this.getOwnTake(db, userId, takeId);
    if (!take.audioKey || take.audioDeletedAt) throw AppError.notFound("This recording has been deleted");
    const data = await getAudioStorage().get(take.audioKey);
    if (!data) throw AppError.notFound("This recording has been deleted");
    return { data, mimeType: take.audioMime ?? "audio/webm" };
  },

  /** Replay: the first and the latest fully graded take on the same unit, side by side. */
  async replayForUnit(db: DB, userId: number, unitId: number): Promise<{ first: TakeView | null; latest: TakeView | null }> {
    const where = and(eq(takes.userId, userId), eq(takes.unitId, unitId), eq(takes.status, "graded"), isNull(takes.deletedAt));
    const [first] = await db.select().from(takes).where(where).orderBy(asc(takes.createdAt), asc(takes.id)).limit(1);
    const [latest] = await db.select().from(takes).where(where).orderBy(desc(takes.createdAt), desc(takes.id)).limit(1);
    if (!first || !latest || first.id === latest.id) {
      return { first: first ? toTakeView(first) : null, latest: null };
    }
    return { first: toTakeView(first), latest: toTakeView(latest) };
  },

  /** Records the grade-trust answer ("The grade felt fair") as an event. Only fully graded takes can be rated. */
  async answerSurvey(
    db: DB,
    userId: number,
    input: { takeId: number; answer: "agree" | "neutral" | "disagree" },
    now: Date = new Date(),
  ): Promise<void> {
    const user = await getUser(db, userId);
    const take = await this.getOwnTake(db, userId, input.takeId);
    if (take.status !== "graded") throw AppError.validation("This rep has no full grade to rate");
    await logEvent(db, {
      userId,
      type: "survey_answer",
      date: localDateStr(user.timezone, now),
      takeId: input.takeId,
      meta: { question: "grade_felt_fair", answer: input.answer },
    });
  },
};
