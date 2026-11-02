import { describe, expect, it } from "vitest";
import { computeMetrics, median, metricsToCsv, type MetricsEvent, type MetricsTake, type MetricsUser } from "./metrics";

// Every user signs up on 2026-10-01 (UTC, so day 0 is 2026-10-01).
function user(id: number, cohortGroup: "A" | "B"): MetricsUser {
  return { id, cohortGroup, timezone: "UTC", createdAt: new Date("2026-10-01T10:00:00Z") };
}
function take(userId: number, date: string, gradeMs = 1000, llmCostUsd: number | null = null): MetricsTake {
  return { userId, date, gradeMs, llmCostUsd };
}

const users = [user(1, "A"), user(2, "A"), user(3, "B"), user(4, "B")];

describe("computeMetrics", () => {
  it("computes exact and on-or-after retention per group", () => {
    const takes = [
      take(1, "2026-10-01"), take(1, "2026-10-02"), take(1, "2026-10-08"), // D1 and D7 exact
      take(2, "2026-10-01"), take(2, "2026-10-10"), // D7 on-or-after only
      take(3, "2026-10-02"), // D1 only
    ];
    const { groups } = computeMetrics(users, takes, [], "2026-10-15");
    const a = groups.find((g) => g.group === "A")!;
    const b = groups.find((g) => g.group === "B")!;
    const all = groups.find((g) => g.group === "all")!;

    expect(a.d1).toMatchObject({ eligible: 2, exact: 1, exactPct: 50, onOrAfter: 2, onOrAfterPct: 100 });
    expect(a.d7).toMatchObject({ eligible: 2, exact: 1, exactPct: 50, onOrAfter: 2, onOrAfterPct: 100 });
    expect(b.d1).toMatchObject({ eligible: 2, exact: 1, exactPct: 50 });
    expect(b.d7).toMatchObject({ eligible: 2, exact: 0, exactPct: 0, onOrAfterPct: 0 });
    expect(all.d7.exactPct).toBe(25);
  });

  it("does not count users toward a day that has not happened yet", () => {
    const { groups } = computeMetrics(users, [], [], "2026-10-15");
    expect(groups[0]!.d28).toMatchObject({ eligible: 0, exactPct: null, onOrAfterPct: null });
    const later = computeMetrics(users, [], [], "2026-10-29");
    expect(later.groups[0]!.d28.eligible).toBe(2);
  });

  it("computes median reps per active user-week", () => {
    // Week of Mon 2026-10-05: user 1 does 5 reps, user 2 does 1. Week of 2026-10-12: user 1 does 3.
    const takes = [
      ...["05", "06", "07", "08", "09"].map((d) => take(1, `2026-10-${d}`)),
      take(2, "2026-10-06"),
      ...["12", "13", "14"].map((d) => take(1, `2026-10-${d}`)),
    ];
    const { groups } = computeMetrics(users, takes, [], "2026-10-15");
    expect(groups.find((g) => g.group === "A")!.medianRepsPerActiveWeek).toBe(3);
    expect(groups.find((g) => g.group === "B")!.medianRepsPerActiveWeek).toBeNull();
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
    const { groups } = computeMetrics(users, takes, events, "2026-10-15");
    const a = groups.find((g) => g.group === "A")!;
    const all = groups.find((g) => g.group === "all")!;
    expect(a).toMatchObject({ activeUsers: 2, replayUsers: 1, replayPct: 50, surveyAnswers: 2, gradeTrustPct: 50 });
    expect(all).toMatchObject({ activeUsers: 3, replayUsers: 1, replayPct: 33.3, surveyAnswers: 4, gradeTrustPct: 50 });
  });

  it("reports grading latency and mean LLM cost", () => {
    const takes = [take(1, "2026-10-01", 1000, 0.002), take(1, "2026-10-02", 3000, 0.004), take(2, "2026-10-01", 2000, null)];
    const { cost } = computeMetrics(users, takes, [], "2026-10-15");
    expect(cost).toMatchObject({ gradedReps: 3, medianGradeMs: 2000, p95GradeMs: 3000, repsWithCost: 2 });
    expect(cost.meanLlmCostUsd).toBeCloseTo(0.003);
  });

  it("writes a CSV with one row per group", () => {
    const csv = metricsToCsv(computeMetrics(users, [take(1, "2026-10-02")], [], "2026-10-15"));
    const lines = csv.trim().split("\n");
    expect(lines[0]).toMatch(/^group,users,active_users,d1_eligible/);
    expect(lines.slice(1, 4).map((l) => l.split(",")[0])).toEqual(["A", "B", "all"]);
  });
});

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
