import { addDaysStr, daysBetween, localDateStr, mondayOf } from "../lib/dates";

/**
 * Phase 0 kill-gate metrics, computed from plain rows so the maths is unit
 * tested without a database. Retention counts voice reps only (graded takes).
 *
 * Day 0 is the user's signup date in their own timezone.
 * - dN "exact": the user did a graded rep on day N.
 * - dN "on or after": the user did a graded rep on day N or any later day.
 * A user counts toward dN only once day N has passed for them (eligible).
 */

export interface MetricsUser {
  id: number;
  cohortGroup: "A" | "B" | null;
  timezone: string;
  createdAt: Date;
}
export interface MetricsTake {
  userId: number;
  date: string;
  gradeMs: number | null;
  llmCostUsd: number | null;
}
export interface MetricsEvent {
  userId: number;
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
  /** Users with at least one graded rep. */
  activeUsers: number;
  d1: RetentionCell;
  d7: RetentionCell;
  d28: RetentionCell;
  /** Median graded reps per user-week, over weeks in which the user did at least one rep. */
  medianRepsPerActiveWeek: number | null;
  replayUsers: number;
  replayPct: number | null;
  surveyAnswers: number;
  gradeTrustPct: number | null;
}

export interface CostMetrics {
  gradedReps: number;
  medianGradeMs: number | null;
  p95GradeMs: number | null;
  /** Mean LLM cost per graded rep in USD, over reps where the provider reported a cost. */
  meanLlmCostUsd: number | null;
  repsWithCost: number;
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

function retention(users: MetricsUser[], repDates: Map<number, Set<string>>, day: number, today: string): RetentionCell {
  let eligible = 0;
  let exact = 0;
  let onOrAfter = 0;
  for (const user of users) {
    const day0 = localDateStr(user.timezone, user.createdAt);
    const target = addDaysStr(day0, day);
    if (daysBetween(target, today) < 0) continue; // day N has not happened yet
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
  today: string,
): GroupMetrics {
  const ids = new Set(users.map((u) => u.id));
  const groupTakes = takes.filter((t) => ids.has(t.userId));
  const groupEvents = events.filter((e) => ids.has(e.userId));

  const repDates = new Map<number, Set<string>>();
  const repsPerUserWeek = new Map<string, number>();
  for (const t of groupTakes) {
    if (!repDates.has(t.userId)) repDates.set(t.userId, new Set());
    repDates.get(t.userId)!.add(t.date);
    const key = `${t.userId}:${mondayOf(t.date)}`;
    repsPerUserWeek.set(key, (repsPerUserWeek.get(key) ?? 0) + 1);
  }

  const activeUsers = repDates.size;
  const replayUsers = new Set(groupEvents.filter((e) => e.type === "replay").map((e) => e.userId)).size;
  const answers = groupEvents.filter((e) => e.type === "survey_answer");
  const agree = answers.filter((e) => e.meta?.answer === "agree").length;

  return {
    group,
    users: users.length,
    activeUsers,
    d1: retention(users, repDates, 1, today),
    d7: retention(users, repDates, 7, today),
    d28: retention(users, repDates, 28, today),
    medianRepsPerActiveWeek: median([...repsPerUserWeek.values()]),
    replayUsers,
    replayPct: pct(replayUsers, activeUsers),
    surveyAnswers: answers.length,
    gradeTrustPct: pct(agree, answers.length),
  };
}

export function computeMetrics(
  users: MetricsUser[],
  takes: MetricsTake[],
  events: MetricsEvent[],
  today: string,
): { groups: GroupMetrics[]; cost: CostMetrics } {
  const gradeMs = takes.map((t) => t.gradeMs).filter((v): v is number => v !== null);
  const costs = takes.map((t) => t.llmCostUsd).filter((v): v is number => v !== null);
  return {
    groups: [
      groupMetrics("A", users.filter((u) => u.cohortGroup === "A"), takes, events, today),
      groupMetrics("B", users.filter((u) => u.cohortGroup === "B"), takes, events, today),
      groupMetrics("all", users, takes, events, today),
    ],
    cost: {
      gradedReps: takes.length,
      medianGradeMs: median(gradeMs),
      p95GradeMs: percentile(gradeMs, 0.95),
      meanLlmCostUsd: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) / costs.length : null,
      repsWithCost: costs.length,
    },
  };
}

export function metricsToCsv(result: { groups: GroupMetrics[]; cost: CostMetrics }): string {
  const header = [
    "group", "users", "active_users",
    "d1_eligible", "d1_exact_pct", "d1_on_or_after_pct",
    "d7_eligible", "d7_exact_pct", "d7_on_or_after_pct",
    "d28_eligible", "d28_exact_pct", "d28_on_or_after_pct",
    "median_reps_per_active_week", "replay_users", "replay_pct", "survey_answers", "grade_trust_pct",
  ];
  const cell = (v: number | null) => (v === null ? "" : String(v));
  const rows = result.groups.map((g) =>
    [
      g.group, g.users, g.activeUsers,
      g.d1.eligible, cell(g.d1.exactPct), cell(g.d1.onOrAfterPct),
      g.d7.eligible, cell(g.d7.exactPct), cell(g.d7.onOrAfterPct),
      g.d28.eligible, cell(g.d28.exactPct), cell(g.d28.onOrAfterPct),
      cell(g.medianRepsPerActiveWeek), g.replayUsers, cell(g.replayPct), g.surveyAnswers, cell(g.gradeTrustPct),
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
