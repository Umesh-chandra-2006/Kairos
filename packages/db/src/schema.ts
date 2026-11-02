import {
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const BANDS = ["needs_work", "solid", "strong"] as const;
export type Band = (typeof BANDS)[number];

export const COHORT_GROUPS = ["A", "B"] as const;
export type CohortGroup = (typeof COHORT_GROUPS)[number];

/** `graded` takes carry bands; `retry` takes failed the quality gate and carry none. */
export const TAKE_STATUSES = ["graded", "retry"] as const;
export type TakeStatus = (typeof TAKE_STATUSES)[number];

export const EVENT_TYPES = ["app_open", "record", "grade", "retry", "replay", "survey_answer"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

// ---------------------------------------------------------------------------
// users
// ---------------------------------------------------------------------------
export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    /** Phase 0 cohort: A = placement season, B = no deadline. Null until onboarding. */
    cohortGroup: mysqlEnum("cohortGroup", COHORT_GROUPS),
    /** Daily reminder, local time "HH:MM". */
    reminderTime: varchar("reminderTime", { length: 5 }),
    timezone: varchar("timezone", { length: 64 }).default("Asia/Kolkata").notNull(),
    /** When the user accepted audio recording and 30-day storage. */
    consentAt: timestamp("consentAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export type User = typeof users.$inferSelect;

// ---------------------------------------------------------------------------
// refresh_tokens: only SHA-256 hashes are stored
// ---------------------------------------------------------------------------
export const refreshTokens = mysqlTable(
  "refresh_tokens",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("tokenHash", { length: 128 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    revokedAt: timestamp("revokedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [index("refresh_tokens_user_idx").on(t.userId), uniqueIndex("refresh_tokens_hash_idx").on(t.tokenHash)],
);

// ---------------------------------------------------------------------------
// Path model (PRD "Data model changes")
// ---------------------------------------------------------------------------
export const courses = mysqlTable("courses", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 160 }).notNull(),
  order: int("order").notNull(),
});

export const units = mysqlTable(
  "units",
  {
    id: int("id").autoincrement().primaryKey(),
    courseId: int("courseId")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    order: int("order").notNull(),
    skill: varchar("skill", { length: 160 }).notNull(),
    tip: text("tip").notNull(),
    rubric: text("rubric").notNull(),
  },
  (t) => [uniqueIndex("units_course_order_idx").on(t.courseId, t.order)],
);

export const lessons = mysqlTable(
  "lessons",
  {
    id: int("id").autoincrement().primaryKey(),
    unitId: int("unitId")
      .notNull()
      .references(() => units.id, { onDelete: "cascade" }),
    order: int("order").notNull(),
    promptTemplate: text("promptTemplate").notNull(),
  },
  (t) => [uniqueIndex("lessons_unit_order_idx").on(t.unitId, t.order)],
);

export type Course = typeof courses.$inferSelect;
export type Unit = typeof units.$inferSelect;
export type Lesson = typeof lessons.$inferSelect;

// ---------------------------------------------------------------------------
// takes: one spoken rep. Bands only; no numeric score is ever stored.
// ---------------------------------------------------------------------------
export const takes = mysqlTable(
  "takes",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lessonId: int("lessonId")
      .notNull()
      .references(() => lessons.id),
    /** Denormalised from the lesson so replay can find first/latest per unit. */
    unitId: int("unitId")
      .notNull()
      .references(() => units.id),
    /** The user's local calendar date, YYYY-MM-DD. Drives streak and retention. */
    date: varchar("date", { length: 10 }).notNull(),
    status: mysqlEnum("status", TAKE_STATUSES).notNull(),
    retryReason: varchar("retryReason", { length: 40 }),
    transcript: text("transcript").notNull(),
    durationSec: real("durationSec").notNull(),
    wpm: real("wpm"),
    fillers: int("fillers"),
    /** Pauses longer than 2 seconds. */
    pauses: int("pauses"),
    contentBand: mysqlEnum("contentBand", BANDS),
    structureBand: mysqlEnum("structureBand", BANDS),
    deliveryBand: mysqlEnum("deliveryBand", BANDS),
    actionItem: varchar("actionItem", { length: 400 }),
    xpAwarded: int("xpAwarded").default(0).notNull(),
    /** Raw audio storage key; nulled when the audio is deleted after 30 days. */
    audioKey: varchar("audioKey", { length: 255 }),
    audioMime: varchar("audioMime", { length: 80 }),
    audioDeletedAt: timestamp("audioDeletedAt"),
    asrModel: varchar("asrModel", { length: 120 }),
    llmModel: varchar("llmModel", { length: 160 }),
    /** Token usage and cost of the one grading call, for the per-rep cost check. */
    llmPromptTokens: int("llmPromptTokens"),
    llmCompletionTokens: int("llmCompletionTokens"),
    llmCostUsd: real("llmCostUsd"),
    /** Wall-clock grading latency, for per-rep cost and latency tracking. */
    gradeMs: int("gradeMs"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [
    index("takes_user_date_idx").on(t.userId, t.date),
    index("takes_user_unit_idx").on(t.userId, t.unitId, t.createdAt),
    index("takes_created_idx").on(t.createdAt),
  ],
);

export type Take = typeof takes.$inferSelect;

// ---------------------------------------------------------------------------
// progress: one row per user per course
// ---------------------------------------------------------------------------
export const progress = mysqlTable(
  "progress",
  {
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: int("courseId")
      .notNull()
      .references(() => courses.id),
    currentUnitId: int("currentUnitId").references(() => units.id),
    xp: int("xp").default(0).notNull(),
    streak: int("streak").default(0).notNull(),
    longestStreak: int("longestStreak").default(0).notNull(),
    freezesRemaining: int("freezesRemaining").default(1).notNull(),
    lastActiveDate: varchar("lastActiveDate", { length: 10 }),
    lastFreezeRefill: varchar("lastFreezeRefill", { length: 10 }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.courseId] })],
);

export type Progress = typeof progress.$inferSelect;

// ---------------------------------------------------------------------------
// events: Phase 0 measurement (app open, record, grade, replay, survey)
// ---------------------------------------------------------------------------
export const events = mysqlTable(
  "events",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: mysqlEnum("type", EVENT_TYPES).notNull(),
    /** The user's local calendar date, YYYY-MM-DD. */
    date: varchar("date", { length: 10 }).notNull(),
    takeId: int("takeId"),
    meta: json("meta").$type<Record<string, unknown>>(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [index("events_user_type_idx").on(t.userId, t.type, t.date), index("events_type_date_idx").on(t.type, t.date)],
);
