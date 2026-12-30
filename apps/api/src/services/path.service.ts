import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { courses, lessons, progress, takes, units, type Band, type Progress } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { localDateStr } from "../lib/dates";
import { gradeExpectedSoon } from "./heldGrades";
import { MAX_HELD_ATTEMPTS } from "./heldLimits";
import { visibleStreak } from "./streak";
import { getUser } from "./user.service";

/**
 * The learning path. Rules for Phase 0:
 * - A lesson is done once it has one graded or held take (a held take is a
 *   counted rep whose content grade is still on its way).
 * - One new lesson unlocks per local day, so ~25 prompts last the 4-week test.
 * - Done lessons can be retaken any time (retakes never unlock the next lesson early).
 * - When every lesson is done, the daily rep becomes the lesson practised longest ago.
 */

export type LessonStatus = "done" | "available" | "locked";

export interface PathLesson {
  id: number;
  order: number;
  /** Short name, for locked reps too. */
  name: string;
  prompt: string;
  status: LessonStatus;
  /** Bands of the latest graded take, if any. */
  latest: { contentBand: Band; structureBand: Band; deliveryBand: Band | null } | null;
  /** The newest answer that was not deleted, graded or not, to open or play. Bands are null while they are on their way. */
  latestTake: LatestTake | null;
}

export interface LatestTake {
  id: number;
  date: string;
  durationSec: number;
  hasAudio: boolean;
  contentBand: Band | null;
  structureBand: Band | null;
  deliveryBand: Band | null;
}

export interface PathUnit {
  id: number;
  order: number;
  skill: string;
  tip: string;
  lessons: PathLesson[];
  /** Number of graded takes in this unit; replay needs at least 2. */
  gradedTakes: number;
}

export interface PathView {
  course: { id: number; title: string };
  units: PathUnit[];
  progress: { xp: number; streak: number; longestStreak: number; freezesRemaining: number };
  today: {
    date: string;
    /** The lesson to do today; null only if the course has no lessons. */
    lessonId: number | null;
    /** True once a rep (graded or held) exists for today. */
    repDone: boolean;
    courseComplete: boolean;
  };
  /**
   * Takes held in the last 3 days because no AI grader was free, newest first.
   * "pending" ones are still waiting; "graded" ones have their full grade now; "ungraded" ones will not get it.
   */
  heldTakes: Array<{ takeId: number; lessonId: number; date: string; status: "pending" | "graded" | "ungraded"; soon: boolean }>;
}

interface LessonRow {
  id: number;
  order: number;
  unitId: number;
  name: string;
  promptTemplate: string;
}

export async function getCourse1(db: DB): Promise<{ id: number; title: string }> {
  const [course] = await db.select().from(courses).where(eq(courses.order, 1));
  if (!course) throw new AppError(500, "internal", "Course 1 is not seeded. Run: pnpm db:seed");
  return { id: course.id, title: course.title };
}

export async function getOrCreateProgress(db: DB, userId: number, courseId: number): Promise<Progress> {
  const where = and(eq(progress.userId, userId), eq(progress.courseId, courseId));
  const [row] = await db.select().from(progress).where(where);
  if (row) return row;
  await db.insert(progress).values({ userId, courseId }).onDuplicateKeyUpdate({ set: { courseId } });
  const [created] = await db.select().from(progress).where(where);
  return created!;
}

interface PathState {
  orderedLessons: LessonRow[];
  /** lessonId -> local date of the first graded or held take. */
  firstDone: Map<number, string>;
  /** lessonId -> createdAt of the latest graded or held take. */
  lastDone: Map<number, Date>;
  latestBands: Map<number, PathLesson["latest"]>;
  latestTake: Map<number, LatestTake>;
  gradedPerUnit: Map<number, number>;
  gradedToday: boolean;
  /** The lesson to do today, per the rules above. */
  todayLessonId: number | null;
  /** Lesson ids the user may record right now. */
  recordable: Set<number>;
  courseComplete: boolean;
}

async function loadState(db: DB, userId: number, courseId: number, today: string): Promise<{ state: PathState; unitRows: (typeof units.$inferSelect)[] }> {
  const unitRows = await db.select().from(units).where(eq(units.courseId, courseId)).orderBy(asc(units.order));
  const unitOrder = new Map(unitRows.map((u) => [u.id, u.order]));
  const lessonRows = await db
    .select({ id: lessons.id, order: lessons.order, unitId: lessons.unitId, name: lessons.name, promptTemplate: lessons.promptTemplate })
    .from(lessons)
    .innerJoin(units, eq(lessons.unitId, units.id))
    .where(eq(units.courseId, courseId));
  const orderedLessons = lessonRows.sort(
    (a, b) => (unitOrder.get(a.unitId) ?? 0) - (unitOrder.get(b.unitId) ?? 0) || a.order - b.order,
  );

  const graded = await db
    .select({
      id: takes.id,
      durationSec: takes.durationSec,
      audioKey: takes.audioKey,
      audioDeletedAt: takes.audioDeletedAt,
      lessonId: takes.lessonId,
      unitId: takes.unitId,
      date: takes.date,
      createdAt: takes.createdAt,
      contentBand: takes.contentBand,
      structureBand: takes.structureBand,
      deliveryBand: takes.deliveryBand,
      status: takes.status,
      deletedAt: takes.deletedAt,
    })
    .from(takes)
    .where(and(eq(takes.userId, userId), inArray(takes.status, ["graded", "pending"])))
    .orderBy(asc(takes.createdAt), asc(takes.id));

  const firstDone = new Map<number, string>();
  const lastDone = new Map<number, Date>();
  const latestBands = new Map<number, PathLesson["latest"]>();
  const latestTake = new Map<number, LatestTake>();
  const gradedPerUnit = new Map<number, number>();
  let gradedToday = false;
  for (const t of graded) {
    // The earliest day, not the first to arrive: a rep sent late belongs to the day it was spoken.
    const first = firstDone.get(t.lessonId);
    if (first === undefined || t.date < first) firstDone.set(t.lessonId, t.date);
    lastDone.set(t.lessonId, t.createdAt);
    if (t.status === "graded" && !t.deletedAt) gradedPerUnit.set(t.unitId, (gradedPerUnit.get(t.unitId) ?? 0) + 1);
    if (!t.deletedAt) {
      latestTake.set(t.lessonId, {
        id: t.id,
        date: t.date,
        durationSec: t.durationSec,
        hasAudio: Boolean(t.audioKey) && !t.audioDeletedAt,
        contentBand: t.contentBand,
        structureBand: t.structureBand,
        deliveryBand: t.deliveryBand,
      });
    }
    if (t.date === today) gradedToday = true;
    if (t.contentBand && t.structureBand) {
      latestBands.set(t.lessonId, {
        contentBand: t.contentBand,
        structureBand: t.structureBand,
        deliveryBand: t.deliveryBand,
      });
    }
  }

  const nextNew = orderedLessons.find((l) => !firstDone.has(l.id)) ?? null;
  const newDoneToday = orderedLessons.find((l) => firstDone.get(l.id) === today) ?? null;
  const courseComplete = orderedLessons.length > 0 && nextNew === null;

  let todayLessonId: number | null;
  if (newDoneToday) {
    todayLessonId = newDoneToday.id;
  } else if (nextNew) {
    todayLessonId = nextNew.id;
  } else {
    // Course complete: practise the lesson done longest ago.
    const oldest = [...orderedLessons].sort(
      (a, b) => (lastDone.get(a.id)?.getTime() ?? 0) - (lastDone.get(b.id)?.getTime() ?? 0),
    )[0];
    todayLessonId = oldest?.id ?? null;
  }

  const recordable = new Set<number>(firstDone.keys());
  if (nextNew && !newDoneToday) recordable.add(nextNew.id);

  return {
    unitRows,
    state: { orderedLessons, firstDone, lastDone, latestBands, latestTake, gradedPerUnit, gradedToday, todayLessonId, recordable, courseComplete },
  };
}

function heldStatus(t: { status: string; attempts: number }): "graded" | "ungraded" | "pending" {
  if (t.status === "graded") return "graded";
  return t.attempts >= MAX_HELD_ATTEMPTS ? "ungraded" : "pending";
}

export const pathService = {
  async getPath(db: DB, userId: number, now: Date = new Date()): Promise<PathView> {
    const user = await getUser(db, userId);
    const today = localDateStr(user.timezone, now);
    const course = await getCourse1(db);
    const prog = await getOrCreateProgress(db, userId, course.id);
    const { state, unitRows } = await loadState(db, userId, course.id, today);
    const visible = visibleStreak(prog, today);
    const held = await db
      .select({ takeId: takes.id, lessonId: takes.lessonId, date: takes.date, status: takes.status, attempts: takes.gradeAttempts, asrModel: takes.asrModel, heldAt: takes.heldAt })
      .from(takes)
      .where(and(eq(takes.userId, userId), isNotNull(takes.heldAt), gte(takes.heldAt, new Date(now.getTime() - 3 * 86_400_000))))
      .orderBy(asc(takes.heldAt));

    return {
      course,
      units: unitRows.map((u) => ({
        id: u.id,
        order: u.order,
        skill: u.skill,
        tip: u.tip,
        gradedTakes: state.gradedPerUnit.get(u.id) ?? 0,
        lessons: state.orderedLessons
          .filter((l) => l.unitId === u.id)
          .map((l) => ({
            id: l.id,
            order: l.order,
            name: l.name,
            prompt: l.promptTemplate,
            status: state.firstDone.has(l.id) ? "done" : state.recordable.has(l.id) ? "available" : "locked",
            latest: state.latestBands.get(l.id) ?? null,
            latestTake: state.latestTake.get(l.id) ?? null,
          })),
      })),
      progress: {
        xp: prog.xp,
        streak: visible.streak,
        longestStreak: prog.longestStreak,
        freezesRemaining: visible.freezesRemaining,
      },
      today: {
        date: today,
        lessonId: state.todayLessonId,
        repDone: state.gradedToday,
        courseComplete: state.courseComplete,
      },
      heldTakes: held
        .reverse()
        .map((t) => ({ takeId: t.takeId, lessonId: t.lessonId, date: t.date, status: heldStatus(t), soon: gradeExpectedSoon({ ...t, gradeAttempts: t.attempts }, now) })),
    };
  },

  async getLessonWithUnit(db: DB, lessonId: number) {
    const [row] = await db
      .select({ lesson: lessons, unit: units })
      .from(lessons)
      .innerJoin(units, eq(lessons.unitId, units.id))
      .where(eq(lessons.id, lessonId));
    if (!row) throw AppError.notFound("Lesson not found");
    return row;
  },

  /** Loads a lesson with its unit and checks the user may record it now. */
  async getRecordableLesson(db: DB, userId: number, lessonId: number, today: string) {
    const [row] = await db
      .select({ lesson: lessons, unit: units })
      .from(lessons)
      .innerJoin(units, eq(lessons.unitId, units.id))
      .where(eq(lessons.id, lessonId));
    if (!row) throw AppError.notFound("Lesson not found");
    const { state } = await loadState(db, userId, row.unit.courseId, today);
    if (!state.recordable.has(lessonId)) {
      throw AppError.forbidden("This lesson is locked. One new lesson unlocks each day.");
    }
    return { ...row, isFirstGradedTakeOfLesson: !state.firstDone.has(lessonId) };
  },
};
