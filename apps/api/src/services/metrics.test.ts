import { describe, expect, it } from "vitest";
import {
  computeMetrics,
  killGateReport,
  killGates,
  median,
  metricsToCsv,
  type MetricsEvent,
  type MetricsTake,
  type MetricsUser,
} from "./metrics";

// Every user signs up on 2026-10-01 (UTC, so day 0 is 2026-10-01, a Thursday).
function user(id: number | string, cohortGroup: "A" | "B", timezone = "UTC"): MetricsUser {
  return { id, cohortGroup, timezone, createdAt: new Date("2026-10-01T10:00:00Z") };
}
function take(userId: number | string, date: string, gradeMs = 1000, llmCostUsd: number | null = null): MetricsTake {
  return { userId, date, gradeMs, llmCostUsd };
}
const at = (date: string) => new Date(`${date}T12:00:00Z`);

const users = [user(1, "A"), user(2, "A"), user(3, "B"), user(4, "B")];

describe("computeMetrics", () => {
  it("computes exact (gate) and on-or-after retention per group", () => {
    const takes = [
      take(1, "2026-10-01"), take(1, "2026-10-02"), take(1, "2026-10-08"), // D1 and D7 exact
      take(2, "2026-10-01"), take(2, "2026-10-10"), // D7 on-or-after only
      take(3, "2026-10-02"), // D1 only
    ];
    const { groups } = computeMetrics(users, takes, [], at("2026-10-15"));
    const a = groups.find((g) => g.group === "A")!;
    const b = groups.find((g) => g.group === "B")!;
    const all = groups.find((g) => g.group === "all")!;

    expect(a.d1).toMatchObject({ eligible: 2, exact: 1, exactPct: 50, onOrAfter: 2, onOrAfterPct: 100 });
    expect(a.d7).toMatchObject({ eligible: 2, exact: 1, exactPct: 50, onOrAfter: 2, onOrAfterPct: 100 });
    expect(b.d1).toMatchObject({ eligible: 2, exact: 1, exactPct: 50 });
    expect(b.d7).toMatchObject({ eligible: 2, exact: 0, exactPct: 0, onOrAfterPct: 0 });
    expect(all.d7.exactPct).toBe(25);
  });

  it("counts a user toward day N only after day N has ended in their timezone", () => {
    expect(computeMetrics(users, [], [], at("2026-10-15")).groups[0]!.d28.eligible).toBe(0);
    // Day 28 is 2026-10-29: still in progress that day, so nobody is eligible yet.
    expect(computeMetrics(users, [], [], at("2026-10-29")).groups[0]!.d28.eligible).toBe(0);
    expect(computeMetrics(users, [], [], at("2026-10-30")).groups[0]!.d28.eligible).toBe(2);

    // 2026-10-08 20:00 UTC is already 2026-10-09 in India, so an IST user's day 7 has ended.
    const ist = [user(9, "A", "Asia/Kolkata")];
    expect(computeMetrics(ist, [], [], new Date("2026-10-08T20:00:00Z")).groups[0]!.d7.eligible).toBe(1);
    expect(computeMetrics([user(9, "A")], [], [], new Date("2026-10-08T20:00:00Z")).groups[0]!.d7.eligible).toBe(0);
  });

  it("measures days per week, so retakes on one day count once", () => {
    // Week 0 is 2026-10-01..07. User 1 does 3 reps on one day, user 2 does 1 rep.
    const takes = [take(1, "2026-10-03"), take(1, "2026-10-03"), take(1, "2026-10-03"), take(2, "2026-10-04")];
    const a = computeMetrics(users, takes, [], at("2026-10-08")).groups.find((g) => g.group === "A")!;
    expect(a.medianRepsPerWeek).toBe(2);
    expect(a.medianDaysPerWeek).toBe(1);
  });

  it("uses weeks counted from signup and skips the week still in progress", () => {
    // Week 0: 10-01..07 (3 days), week 1: 10-08..14 (5 days), week 2 (10-15..21) is in progress.
    const takes = [
      ...["01", "02", "05"].map((d) => take(1, `2026-10-${d}`)),
      ...["08", "09", "10", "12", "14"].map((d) => take(1, `2026-10-${d}`)),
      take(1, "2026-10-15"),
    ];
    const a = computeMetrics(users, takes, [], at("2026-10-16")).groups.find((g) => g.group === "A")!;
    expect(a.medianDaysPerWeek).toBe(4);
    // Nobody in B ever did a rep: no active user, so nothing to measure rather than 0.
    expect(computeMetrics(users, takes, [], at("2026-10-16")).groups.find((g) => g.group === "B")!.medianDaysPerWeek).toBeNull();
  });

  it("counts a finished week with no reps as 0 days", () => {
    // User 1 practises on 5 days of week 0, then stops: weeks 0 to 2 are 5, 0 and 0.
    const takes = ["01", "02", "03", "04", "05"].map((d) => take(1, `2026-10-${d}`));
    const daysPerWeek = (date: string) => computeMetrics(users, takes, [], at(date)).groups.find((g) => g.group === "A")!.medianDaysPerWeek;
    expect(daysPerWeek("2026-10-07")).toBeNull(); // week 0 still has a day to run
    expect(daysPerWeek("2026-10-08")).toBe(5);
    expect(daysPerWeek("2026-10-14")).toBe(5); // the empty week 1 is not over yet
    expect(daysPerWeek("2026-10-15")).toBe(2.5);
    expect(daysPerWeek("2026-10-22")).toBe(0);

    // Empty weeks before a first rep count too.
    const late = computeMetrics(users, [take(3, "2026-10-15")], [], at("2026-10-22")).groups.find((g) => g.group === "B")!;
    expect(late.medianDaysPerWeek).toBe(0);
  });

  it("keeps plays outside the comparison screen out of the replay gate", () => {
    const played: MetricsEvent[] = [
      { userId: 1, type: "replay", meta: { unitId: 1, takeId: 4 } },
      { userId: 2, type: "replay", meta: { source: "result", takeId: 5 } },
    ];
    const both = [user(1, "A"), user(2, "A")];
    const [a] = computeMetrics(both, [take(1, "2026-10-02"), take(2, "2026-10-02")], played, at("2026-10-15")).groups;
    expect(a).toMatchObject({ replayUsers: 1, replayPct: 50, playbackUsers: 2 });
  });

  it("computes replay usage over active users and grade trust over answers", () => {
    const takes = [take(1, "2026-10-01"), take(2, "2026-10-01"), take(3, "2026-10-01")];
    const events: MetricsEvent[] = [
      { userId: 1, type: "replay", meta: null },
      { userId: 1, type: "replay", meta: null },
      { userId: 1, type: "survey_answer", meta: { answer: "agree" } },
      { userId: 2, type: "survey_answer", meta: { answer: "disagree" } },
      { userId: 3, type: "survey_answer", meta: { answer: "agree" } },
      { userId: 3, type: "survey_answer", meta: { answer: "neutral" } },
    ];
    const { groups } = computeMetrics(users, takes, events, at("2026-10-15"));
    const a = groups.find((g) => g.group === "A")!;
    const all = groups.find((g) => g.group === "all")!;
    expect(a).toMatchObject({ activeUsers: 2, replayUsers: 1, replayPct: 50, surveyAnswers: 2, gradeTrustPct: 50 });
    expect(all).toMatchObject({ activeUsers: 3, replayUsers: 1, replayPct: 33.3, surveyAnswers: 4, gradeTrustPct: 50 });
  });

  it("counts deleted-account tombstones like any other user", () => {
    const withDeleted = [...users, user("d1", "B")];
    const takes = [take("d1", "2026-10-02")];
    const b = computeMetrics(withDeleted, takes, [], at("2026-10-15")).groups.find((g) => g.group === "B")!;
    expect(b).toMatchObject({ users: 3, activeUsers: 1 });
    expect(b.d1).toMatchObject({ eligible: 3, exact: 1 });
  });

  it("reports grading latency and mean LLM cost", () => {
    const takes = [take(1, "2026-10-01", 1000, 0.002), take(1, "2026-10-02", 3000, 0.004), take(2, "2026-10-01", 2000, null)];
    const { cost } = computeMetrics(users, takes, [], at("2026-10-15"));
    expect(cost).toMatchObject({ gradedReps: 3, medianGradeMs: 2000, p95GradeMs: 3000, repsWithCost: 2 });
    expect(cost.meanLlmCostUsd).toBeCloseTo(0.003);
  });

  it("writes a CSV with one row per group", () => {
    const csv = metricsToCsv(computeMetrics(users, [take(1, "2026-10-02")], [], at("2026-10-15")));
    const lines = csv.trim().split("\n");
    expect(lines[0]).toMatch(/^group,users,active_users,d1_eligible,d1_pct,d1_on_or_after_pct/);
    expect(lines[0]).toContain(",median_days_per_week,median_reps_per_week,");
    expect(lines.slice(1, 4).map((l) => l.split(",")[0])).toEqual(["A", "B", "all"]);
  });
});

describe("killGates", () => {
  it("marks each PRD gate pass, fail or not yet", () => {
    // Users 1 and 3 do a rep on day 7; nobody has reached day 28.
    const takes = [take(1, "2026-10-08"), take(3, "2026-10-08")];
    const rows = killGates(computeMetrics(users, takes, [], at("2026-10-15")));
    const find = (metric: RegExp, group: string) => rows.find((r) => metric.test(r.metric) && r.group === group)!;
    expect(find(/^D7/, "A")).toMatchObject({ value: 50, status: "pass" });
    expect(find(/^D7/, "all")).toMatchObject({ value: 50, passLine: 40, status: "pass" });
    expect(find(/^D28/, "A")).toMatchObject({ status: "not yet" });
    expect(find(/^D28/, "B")).toMatchObject({ passLine: 20 });
    expect(find(/trust/, "all")).toMatchObject({ status: "not yet" });
    expect(find(/^Days per week/, "all")).toMatchObject({ value: 0.5, passLine: 4, status: "fail" });
    expect(find(/Replay/, "all")).toMatchObject({ value: 0, status: "fail" });
    expect(killGateReport(computeMetrics(users, takes, [], at("2026-10-15")))).toMatch(/PASS +D7 retention/);
  });
});

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
