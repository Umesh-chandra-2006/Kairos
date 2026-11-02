// Prints the Phase 0 kill-gate metrics as CSV.
// Usage: pnpm --filter @kairos/api metrics > metrics.csv
import "@kairos/config";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "@kairos/db/client";
import { events, takes, users } from "@kairos/db/schema";
import { dateStr } from "../src/lib/dates";
import { computeMetrics, metricsToCsv } from "../src/services/metrics";

const db = getDb();
const userRows = await db
  .select({ id: users.id, cohortGroup: users.cohortGroup, timezone: users.timezone, createdAt: users.createdAt })
  .from(users);
const takeRows = await db
  .select({ userId: takes.userId, date: takes.date, gradeMs: takes.gradeMs, llmCostUsd: takes.llmCostUsd })
  .from(takes)
  .where(eq(takes.status, "graded"));
const eventRows = await db.select({ userId: events.userId, type: events.type, meta: events.meta }).from(events);
await closeDb();

process.stdout.write(metricsToCsv(computeMetrics(userRows, takeRows, eventRows, dateStr())));
