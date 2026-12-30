import {
  boolean,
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

/**
 * `graded` takes carry all three bands. `pending` takes were held because no
 * AI grader had capacity: delivery is measured and the rep counts, and content
 * and structure are graded later. `retry` takes failed the quality gate.
 */
export const TAKE_STATUSES = ["graded", "pending", "retry"] as const;
export type TakeStatus = (typeof TAKE_STATUSES)[number];

export const EVENT_TYPES = [
  "app_open",
  "record",
  "grade",
  "retry",
  "replay",
  "survey_answer",
  "grade_held",
  "stt_failed",
] as const;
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
    /** Which wording of the consent they accepted. 1: recordings stay on the Kairos server. 2: AssemblyAI may turn them into text. 3: names Cloudflare as the grader. */
    consentVersion: int("consentVersion").default(1).notNull(),
    /** Names the user says in answers (college, companies, projects), so speech-to-text spells them right. */
    speechNames: json("speechNames").$type<string[]>(),
    /** When the user confirmed, at sign-up, that they are 18 or over. */
    adultConfirmedAt: timestamp("adultConfirmedAt"),
    /** Optional: when the user let the pilot team read the text of their answers to check the grader. Null = no. */
    graderReviewAt: timestamp("graderReviewAt"),
    /** When the first-time tour was finished or skipped; it opens by itself only before that. */
    tourSeenAt: timestamp("tourSeenAt"),
    /** Test and team accounts are left out of the kill-gate metrics. */
    excludeFromMetrics: boolean("excludeFromMetrics").default(false).notNull(),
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
    /** Set on first use. The token stays usable for a short grace period after, so two tabs or a lost response do not sign the user out. */
    rotatedAt: timestamp("rotatedAt"),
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
    /** Short name, also shown while the rep is locked: says what it practises, not the question. */
    name: varchar("name", { length: 60 }).default("").notNull(),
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
    /** Longest stretch of voice with no words in it (humming, a tune), and where it starts. Null: not measured. */
    wordlessMs: int("wordlessMs"),
    wordlessAtMs: int("wordlessAtMs"),
    contentBand: mysqlEnum("contentBand", BANDS),
    structureBand: mysqlEnum("structureBand", BANDS),
    deliveryBand: mysqlEnum("deliveryBand", BANDS),
    actionItem: varchar("actionItem", { length: 400 }),
    xpAwarded: int("xpAwarded").default(0).notNull(),
    /** Raw audio storage key; nulled when the audio is deleted after 30 days. */
    audioKey: varchar("audioKey", { length: 255 }),
    audioMime: varchar("audioMime", { length: 80 }),
    audioDeletedAt: timestamp("audioDeletedAt"),
    /** What wrote the transcript. Null on a pending rep: the recording is kept and still waits for speech-to-text. */
    asrModel: varchar("asrModel", { length: 120 }),
    llmModel: varchar("llmModel", { length: 160 }),
    /** Token usage and cost of the one grading call, for the per-rep cost check. */
    llmPromptTokens: int("llmPromptTokens"),
    llmCompletionTokens: int("llmCompletionTokens"),
    llmCostUsd: real("llmCostUsd"),
    /** Cloudflare's unit, worked out from the tokens; null for other providers. */
    llmNeurons: real("llmNeurons"),
    /** How long the grading request took. */
    llmMs: int("llmMs"),
    /** From receiving the recording to having the delivery feedback. */
    gradeMs: int("gradeMs"),
    /** The client's id for this recording, so a resent upload never makes a second take. */
    clientKey: varchar("clientKey", { length: 64 }),
    /** Held-grade attempts so far (pending takes only). */
    gradeAttempts: int("gradeAttempts").default(0).notNull(),
    /** When content and structure were graded; later than createdAt for a held take. */
    gradedAt: timestamp("gradedAt"),
    /** When the rep was saved to wait for its grade (every rep since background grading); kept after it is graded. */
    heldAt: timestamp("heldAt"),
    /** Set while a grading request runs for this rep, so a second can never run beside it. */
    gradingStartedAt: timestamp("gradingStartedAt"),
    /**
     * Set when the user deleted this recording. Everything they said and every measurement is blanked;
     * the row stays, as "graded", so the day, the lesson, the streak and the daily maximum still count it.
     */
    deletedAt: timestamp("deletedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [
    index("takes_user_date_idx").on(t.userId, t.date),
    index("takes_user_unit_idx").on(t.userId, t.unitId, t.createdAt),
    index("takes_created_idx").on(t.createdAt),
    index("takes_status_idx").on(t.status, t.createdAt),
    uniqueIndex("takes_user_client_key_idx").on(t.userId, t.clientKey),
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

// ---------------------------------------------------------------------------
// deleted_accounts: what the kill-gate metrics need after an account is
// deleted, with nothing that identifies the person (no name, email or text).
// ---------------------------------------------------------------------------
export const deletedAccounts = mysqlTable("deleted_accounts", {
  id: int("id").autoincrement().primaryKey(),
  cohortGroup: mysqlEnum("cohortGroup", COHORT_GROUPS),
  timezone: varchar("timezone", { length: 64 }).notNull(),
  signupAt: timestamp("signupAt").notNull(),
  deletedAt: timestamp("deletedAt").defaultNow().notNull(),
  /** Local dates (YYYY-MM-DD) on which the account did a rep. */
  repDates: json("repDates").$type<string[]>().notNull(),
  excludeFromMetrics: boolean("excludeFromMetrics").default(false).notNull(),
});

// ---------------------------------------------------------------------------
// llm_usage: requests per AI grader per UTC day, for the free-plan daily limits
// ---------------------------------------------------------------------------
export const llmUsage = mysqlTable(
  "llm_usage",
  {
    /** UTC date, YYYY-MM-DD. */
    day: varchar("day", { length: 10 }).notNull(),
    /** What the daily limit applies to: "openrouter" (account-wide) or "groq:<model>". */
    quotaKey: varchar("quotaKey", { length: 191 }).notNull(),
    requests: int("requests").default(0).notNull(),
    failures: int("failures").default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.quotaKey] })],
);

// ---------------------------------------------------------------------------
// stt_deletions: transcripts AssemblyAI made and has not yet confirmed
// deleting. Only its ids: nothing here says whose they are.
// ---------------------------------------------------------------------------
export const sttDeletions = mysqlTable("stt_deletions", {
  transcriptId: varchar("transcriptId", { length: 64 }).primaryKey(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
