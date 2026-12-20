import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { llmUsage } from "@kairos/db/schema";
import type { QuotaStore } from "./llm/chain";

/** Daily request counts per AI grader quota, kept in MySQL so a restart does not reset them. */
export class DbQuotaStore implements QuotaStore {
  constructor(private readonly db: DB) {}

  async tryTake(quotaKey: string, dailyLimit: number, day: string): Promise<boolean> {
    await this.db.insert(llmUsage).ignore().values({ day, quotaKey, requests: 0, failures: 0 });
    const where =
      dailyLimit > 0
        ? and(eq(llmUsage.day, day), eq(llmUsage.quotaKey, quotaKey), lt(llmUsage.requests, dailyLimit))
        : and(eq(llmUsage.day, day), eq(llmUsage.quotaKey, quotaKey));
    const [result] = await this.db
      .update(llmUsage)
      .set({ requests: sql`${llmUsage.requests} + 1` })
      .where(where);
    // mysql2 reports matched rows, and the WHERE only matches while under the limit.
    return result.affectedRows > 0;
  }

  async recordFailure(quotaKey: string, day: string): Promise<void> {
    await this.db
      .update(llmUsage)
      .set({ failures: sql`${llmUsage.failures} + 1` })
      .where(and(eq(llmUsage.day, day), eq(llmUsage.quotaKey, quotaKey)));
  }
}

/** Usage for the last few UTC days, newest first, for the ops report. */
export async function recentLLMUsage(db: DB, limit = 30) {
  return db.select().from(llmUsage).orderBy(desc(llmUsage.day), llmUsage.quotaKey).limit(limit);
}
