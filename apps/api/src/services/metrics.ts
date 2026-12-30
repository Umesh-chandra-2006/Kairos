import { addDaysStr, daysBetween, localDateStr } from "../lib/dates";

/**
 * Phase 0 kill-gate metrics, computed from plain rows so the maths is unit
 * tested without a database. Retention counts voice reps only: graded takes,
 * plus held takes whose content grade is still waiting (the user did speak).
 *
 * Day 0 is the user's signup date in their own timezone.
 * - dN (the kill gate, user decision 2026-12-20): a rep on exactly day N.
 * - dN "on or after" is reported for context only: a rep on day N or later.
 * A user counts toward dN only once day N has ended in their timezone, so a
 * day that is still in progress never drags a rate down.
 */

export interface MetricsUser {
  /** Live users have numeric ids; deleted-account tombstones use "d<id>". */
  id: number | string;
  cohortGroup: "A" | "B" | null;
  timezone: string;
  createdAt: Date;
}
export interface MetricsTake {
  userId: number | string;
  /** The user's local date of the rep, YYYY-MM-DD. */
  date: string;
  gradeMs: number | null;
  llmCostUsd: number | null;
}
export interface MetricsEvent {
  userId: number | string;
  type: string;
  meta: Record<string, unknown> | null;
}

export interface RetentionCell {
  eligible: number;
  exact: number;
  exactPct: number | null;
  onOrAfter: number;
  onOrAfterPct: number | null;
}

export interface GroupMetrics {
  group: "A" | "B" | "all";
  users: number;
  /** Users with at least one rep. */
  activeUsers: number;
  d1: RetentionCell;
  d7: RetentionCell;
  d28: RetentionCell;
  /**
   * The weekly-frequency gate, "days per week" (user decision 2026-12-27): days with at least one
   * finished rep, per user-week. Weeks run from signup (days 0-6, 7-13, ...). Only finished weeks
   * count, and a finished week with no rep counts as 0. Active users only: at least one rep ever.
   */
  medianDaysPerWeek: number | null;
  /** Same weeks, counting every rep including retakes. Context only. */
  medianRepsPerWeek: number | null;
  /** The PRD's replay gate: people who played the first-and-latest comparison. */
  replayUsers: number;
  replayPct: number | null;
  /** People who played any answer anywhere, since update 3.1 (2026-12-30). Context only. */
  playbackUsers: number;
  surveyAnswers: number;
  gradeTrustPct: number | null;
}

export interface CostMetrics {
  /** Reps with a measured grading time (held reps and deleted accounts' reps have none). */
  gradedReps: number;
  medianGradeMs: number | null;
  p95GradeMs: number | null;
  /** Mean LLM cost per graded rep in USD, over reps where the provider reported a cost. */
  meanLlmCostUsd: number | null;
  repsWithCost: number;
}

export interface MetricsResult {
  groups: GroupMetrics[];
  cost: CostMetrics;
}

function pct(n: number, d: number): number | null {
  return d === 0 ? null : Math.round((n / d) * 1000) / 10;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

interface UserDays {
  day0: string;
  today: string;
}

function userDays(user: MetricsUser, now: Date): UserDays {
  return { day0: localDateStr(user.timezone, user.createdAt), today: localDateStr(user.timezone, now) };
}

function retention(users: MetricsUser[], days: Map<MetricsUser["id"], UserDays>, repDates: Map<MetricsUser["id"], Set<string>>, day: number): RetentionCell {
  let eligible = 0;
  let exact = 0;
  let onOrAfter = 0;
  for (const user of users) {
    const { day0, today } = days.get(user.id)!;
    const target = addDaysStr(day0, day);
    if (daysBetween(target, today) <= 0) continue; // day N has not ended yet for this user
    eligible++;
    const dates = repDates.get(user.id) ?? new Set<string>();
    if (dates.has(target)) exact++;
    if ([...dates].some((d) => d >= target)) onOrAfter++;
  }
  return { eligible, exact, exactPct: pct(exact, eligible), onOrAfter, onOrAfterPct: pct(onOrAfter, eligible) };
}

function groupMetrics(
  group: GroupMetrics["group"],
  users: MetricsUser[],
  takes: MetricsTake[],
  events: MetricsEvent[],
  now: Date,
): GroupMetrics {
  const ids = new Set(users.map((u) => u.id));
  const days = new Map(users.map((u) => [u.id, userDays(u, now)]));
  const groupTakes = takes.filter((t) => ids.has(t.userId));
  const groupEvents = events.filter((e) => ids.has(e.userId));

  const repDates = new Map<MetricsUser["id"], Set<string>>();
  for (const t of groupTakes) {
    if (!repDates.has(t.userId)) repDates.set(t.userId, new Set());
    repDates.get(t.userId)!.add(t.date);
  }

  // One entry per active user per finished week, zeros included.
  const daysPerWeek: number[] = [];
  const repsPerWeek: number[] = [];
  for (const [userId, dates] of repDates) {
    const { day0, today } = days.get(userId)!;
    const finishedWeeks = Math.floor(daysBetween(day0, today) / 7);
    const weekOf = (date: string) => Math.floor(daysBetween(day0, date) / 7);
    const own = groupTakes.filter((t) => t.userId === userId);
    for (let week = 0; week < finishedWeeks; week++) {
      daysPerWeek.push([...dates].filter((d) => weekOf(d) === week).length);
      repsPerWeek.push(own.filter((t) => weekOf(t.date) === week).length);
    }
  }

  const activeUsers = repDates.size;
  // Plays outside the comparison screen carry `source`; the gate leaves them out, so it means the same before and after 3.1.
  const plays = groupEvents.filter((e) => e.type === "replay");
  const replayUsers = new Set(plays.filter((e) => !e.meta?.source).map((e) => e.userId)).size;
  const answers = groupEvents.filter((e) => e.type === "survey_answer");
  const agree = answers.filter((e) => e.meta?.answer === "agree").length;

  return {
    group,
    users: users.length,
    activeUsers,
    d1: retention(users, days, repDates, 1),
    d7: retention(users, days, repDates, 7),
    d28: retention(users, days, repDates, 28),
    medianDaysPerWeek: median(daysPerWeek),
    medianRepsPerWeek: median(repsPerWeek),
    replayUsers,
    replayPct: pct(replayUsers, activeUsers),
    playbackUsers: new Set(plays.map((e) => e.userId)).size,
    surveyAnswers: answers.length,
    gradeTrustPct: pct(agree, answers.length),
  };
}

export function computeMetrics(users: MetricsUser[], takes: MetricsTake[], events: MetricsEvent[], now: Date): MetricsResult {
  const gradeMs = takes.map((t) => t.gradeMs).filter((v): v is number => v !== null);
  const costs = takes.map((t) => t.llmCostUsd).filter((v): v is number => v !== null);
  return {
    groups: [
      groupMetrics("A", users.filter((u) => u.cohortGroup === "A"), takes, events, now),
      groupMetrics("B", users.filter((u) => u.cohortGroup === "B"), takes, events, now),
      groupMetrics("all", users, takes, events, now),
    ],
    cost: {
      gradedReps: gradeMs.length,
      medianGradeMs: median(gradeMs),
      p95GradeMs: percentile(gradeMs, 0.95),
      meanLlmCostUsd: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) / costs.length : null,
      repsWithCost: costs.length,
    },
  };
}

export function metricsToCsv(result: MetricsResult): string {
  const header = [
    "group", "users", "active_users",
    "d1_eligible", "d1_pct", "d1_on_or_after_pct",
    "d7_eligible", "d7_pct", "d7_on_or_after_pct",
    "d28_eligible", "d28_pct", "d28_on_or_after_pct",
    "median_days_per_week", "median_reps_per_week",
    "replay_users", "replay_pct", "survey_answers", "grade_trust_pct", "any_playback_users",
  ];
  const cell = (v: number | null) => (v === null ? "" : String(v));
  const rows = result.groups.map((g) =>
    [
      g.group, g.users, g.activeUsers,
      g.d1.eligible, cell(g.d1.exactPct), cell(g.d1.onOrAfterPct),
      g.d7.eligible, cell(g.d7.exactPct), cell(g.d7.onOrAfterPct),
      g.d28.eligible, cell(g.d28.exactPct), cell(g.d28.onOrAfterPct),
      cell(g.medianDaysPerWeek), cell(g.medianRepsPerWeek),
      g.replayUsers, cell(g.replayPct), g.surveyAnswers, cell(g.gradeTrustPct), g.playbackUsers,
    ].join(","),
  );
  const c = result.cost;
  const cost = [
    "",
    "graded_reps,median_grade_ms,p95_grade_ms,mean_llm_cost_usd,reps_with_cost",
    [c.gradedReps, cell(c.medianGradeMs), cell(c.p95GradeMs), cell(c.meanLlmCostUsd), c.repsWithCost].join(","),
  ];
  return [header.join(","), ...rows, ...cost].join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Kill gates (PRD "Metrics and kill gates", decided before launch)
// ---------------------------------------------------------------------------

export type GateStatus = "pass" | "fail" | "not yet";

export interface GateRow {
  metric: string;
  group: GroupMetrics["group"];
  value: number | null;
  passLine: number;
  /** How many users or answers the value is based on. */
  basis: number;
  status: GateStatus;
}

function gate(metric: string, group: GroupMetrics["group"], value: number | null, passLine: number, basis: number): GateRow {
  const status: GateStatus = value === null || basis === 0 ? "not yet" : value >= passLine ? "pass" : "fail";
  return { metric, group, value, passLine, basis, status };
}

/** The PRD's six gates. D7 is shown per group and for everyone; the PRD says "both groups". */
export function killGates(result: MetricsResult): GateRow[] {
  const by = (g: GroupMetrics["group"]) => result.groups.find((x) => x.group === g)!;
  const [a, b, all] = [by("A"), by("B"), by("all")];
  const usersWithWeeks = (g: GroupMetrics) => (g.medianDaysPerWeek === null ? 0 : g.activeUsers);
  return [
    gate("D7 retention, % (rep on day 7)", "A", a.d7.exactPct, 40, a.d7.eligible),
    gate("D7 retention, % (rep on day 7)", "B", b.d7.exactPct, 40, b.d7.eligible),
    gate("D7 retention, % (rep on day 7)", "all", all.d7.exactPct, 40, all.d7.eligible),
    gate("D28 retention, % (rep on day 28)", "A", a.d28.exactPct, 25, a.d28.eligible),
    gate("D28 retention, % (rep on day 28)", "B", b.d28.exactPct, 20, b.d28.eligible),
    gate("Days per week, median per active user", "all", all.medianDaysPerWeek, 4, usersWithWeeks(all)),
    gate("Replay usage, % of active users (first and latest compared)", "all", all.replayPct, 30, all.activeUsers),
    gate("Grade trust, % agree", "all", all.gradeTrustPct, 70, all.surveyAnswers),
  ];
}

export function killGateReport(result: MetricsResult): string {
  const lines = ["Phase 0 kill gates (retention = a rep on exactly day N)", ""];
  for (const row of killGates(result)) {
    const value = row.value === null ? "-" : String(row.value);
    lines.push(
      `${row.status.toUpperCase().padEnd(8)} ${row.metric} [${row.group}]: ${value} (pass line ${row.passLine}, based on ${row.basis})`,
    );
  }
  return lines.join("\n") + "\n";
}
