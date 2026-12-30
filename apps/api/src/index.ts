import { getEnv } from "@kairos/config";
import { getDb, runMigrations, seedCourse1 } from "@kairos/db";
import { createApp } from "./app";
import { logger } from "./lib/logger";
import { warmUpASR } from "./services/asr";
import { startAudioRetentionJob } from "./services/audioRetention";
import { GradeAlert, postAlert } from "./services/gradeAlert";
import { startHeldGradeJob } from "./services/heldGrades";

async function main() {
  const env = getEnv();
  const db = getDb();
  // Both steps are safe to repeat: applied migrations are skipped, and the seed
  // inserts Course 1 when it is missing and updates edited prompts in place.
  await runMigrations(db);
  const seed = await seedCourse1(db);
  if (seed.created) logger.info({ courseId: seed.courseId }, "Seeded Course 1");
  else if (seed.updated + seed.added > 0) logger.info({ ...seed }, "Updated Course 1 content");

  createApp().listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "Kairos API listening");
    startAudioRetentionJob(db);
    const alert = env.ALERT_URL ? new GradeAlert(db, postAlert(env.ALERT_URL), env.ALERT_HELD_MINUTES) : null;
    if (!alert) logger.warn({}, "ALERT_URL is empty: nobody is told when grades wait too long");
    startHeldGradeJob(db, env.HELD_GRADE_RETRY_MINUTES, alert);
    warmUpASR().catch((err) => logger.error({ err }, "Speech-to-text could not start; recordings will fail until it does"));
  });
}

main().catch((err) => {
  logger.error({ err }, "Kairos API failed to start");
  process.exit(1);
});
