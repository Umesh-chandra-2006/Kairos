import path from "node:path";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { getProjectRoot } from "@kairos/config";
import { getDb } from "./client";
import type { DB } from "./client";

export async function runMigrations(db: DB = getDb()): Promise<void> {
  // Resolved from the repo root so it also works from the bundled production build.
  const folder = path.join(getProjectRoot(), "packages", "db", "migrations");
  await migrate(db, { migrationsFolder: folder });
}
