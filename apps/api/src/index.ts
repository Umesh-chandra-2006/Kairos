import { getEnv } from "@kairos/config";
import { getDb, runMigrations, seedCourse1 } from "@kairos/db";
import { createApp } from "./app";
import { logger } from "./lib/logger";
import { startAudioRetentionJob } from "./services/audioRetention";

async function main() {
  const env = getEnv();
  const db = getDb();
  // Both steps are safe to repeat: applied migrations are skipped and the seed only inserts when Course 1 is missing.
  await runMigrations(db);
  const seed = await seedCourse1(db);
  if (seed.created) logger.info({ courseId: seed.courseId }, "Seeded Course 1");

  createApp().listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "Kairos API listening");
    startAudioRetentionJob(db);
  });
}

main().catch((err) => {
  logger.error({ err }, "Kairos API failed to start");
  process.exit(1);
});
