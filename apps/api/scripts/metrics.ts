// Prints the Phase 0 kill-gate metrics.
// Usage: pnpm --filter @kairos/api metrics             kill-gate report (pass / fail / not yet)
//        pnpm --filter @kairos/api metrics -- --csv    per-group table as CSV, for a spreadsheet
// In the server container: node apps/api/dist/metrics.cjs [--csv]
import { logger } from "../src/lib/logger";
import "@kairos/config";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "@kairos/db/client";
import { deletedAccounts, events, takes, users } from "@kairos/db/schema";
import {
  computeMetrics,
  killGateReport,
  metricsToCsv,
  type MetricsEvent,
  type MetricsTake,
  type MetricsUser,
} from "../src/services/metrics";

async function main(): Promise<void> {
  const db = getDb();
  try {
    // Test and team accounts are flagged with `admin exclude <email>` and left out.
    const live = await db
      .select({ id: users.id, cohortGroup: users.cohortGroup, timezone: users.timezone, createdAt: users.createdAt })
      .from(users)
      .where(eq(users.excludeFromMetrics, false));
    const liveIds = new Set<number>(live.map((u) => u.id));
    // Deleted accounts still count: their cohort, timezone, signup time and rep dates were kept.
    const deleted = await db.select().from(deletedAccounts).where(eq(deletedAccounts.excludeFromMetrics, false));

    // A rep is a graded take or a held one (content grade still on its way): the user did speak.
    const takeRows = await db
      .select({ userId: takes.userId, date: takes.date, status: takes.status, gradeMs: takes.gradeMs, createdAt: takes.createdAt, gradedAt: takes.gradedAt, llmCostUsd: takes.llmCostUsd })
      .from(takes)
      .where(inArray(takes.status, ["graded", "pending"]));
    const eventRows = await db.select({ userId: events.userId, type: events.type, meta: events.meta }).from(events);

    const metricUsers: MetricsUser[] = [
      ...live,
      ...deleted.map((d) => ({ id: `d${d.id}`, cohortGroup: d.cohortGroup, timezone: d.timezone, createdAt: d.signupAt })),
    ];
    const metricTakes: MetricsTake[] = [
      ...takeRows
        .filter((t) => liveIds.has(t.userId))
        .map((t) => ({
          userId: t.userId,
          date: t.date,
          gradeMs: t.status === "graded" && t.gradeMs !== null && t.gradedAt ? t.gradeMs + Math.max(0, t.gradedAt.getTime() - t.createdAt.getTime()) : null,
          llmCostUsd: t.llmCostUsd,
        })),
      ...deleted.flatMap((d) => d.repDates.map((date) => ({ userId: `d${d.id}`, date, gradeMs: null, llmCostUsd: null }))),
    ];
    const metricEvents: MetricsEvent[] = eventRows
      .filter((e) => liveIds.has(e.userId))
      .map((e) => ({ userId: e.userId, type: e.type, meta: e.meta as Record<string, unknown> | null }));

    const result = computeMetrics(metricUsers, metricTakes, metricEvents, new Date());
    if (process.argv.includes("--csv")) {
      process.stdout.write(metricsToCsv(result));
      return;
    }
    const all = result.groups.find((g) => g.group === "all")!;
    const excluded = (await db.select({ id: users.id }).from(users).where(eq(users.excludeFromMetrics, true))).length;
    process.stdout.write(killGateReport(result));
    process.stdout.write(
      [
        "",
        `Users counted: ${all.users} (A ${result.groups[0]!.users}, B ${result.groups[1]!.users}, no group ${all.users - result.groups[0]!.users - result.groups[1]!.users}), of them deleted accounts: ${deleted.length}. Left out as test accounts: ${excluded}.`,
        `Active users (at least one rep): ${all.activeUsers}. Median reps per week, including retakes: ${all.medianRepsPerWeek ?? "-"}.`,
        "Replay and grade trust use events, which are removed with an account, so deleted accounts add to the active users but not to those two counts.",
        "",
      ].join("\n"),
    );
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  logger.error({ err }, "Metrics report failed");
  process.exit(1);
});
