import { getEnv } from "@kairos/config";
import { getDb, runMigrations, seedCourse1 } from "@kairos/db";
import { createApp } from "./app";
import { logger } from "./lib/logger";
import { assemblyAIClient, warmUpASR } from "./services/asr";
import { startAudioRetentionJob } from "./services/audioRetention";
import { graderAllowanceResetAt } from "./services/llm";
import { OpsAlerts, postAlert } from "./services/opsAlerts";
import { retryDeletions } from "./services/sttDeletions";
import { startHeldJob } from "./services/heldGrades";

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
    const alerts = env.ALERT_URL ? new OpsAlerts(db, postAlert(env.ALERT_URL), env.ALERT_HELD_MINUTES, graderAllowanceResetAt) : null;
    if (!alerts) logger.warn({}, "ALERT_URL is empty: nobody is told when grades wait too long");
    const assemblyAI = env.ASSEMBLYAI_API_KEY ? assemblyAIClient() : null;
    startHeldJob(db, {
      intervalMinutes: env.HELD_GRADE_RETRY_MINUTES,
      alerts,
      retryDeletions: assemblyAI ? () => retryDeletions(db, (id) => assemblyAI.remove(id)) : undefined,
    });
    warmUpASR().catch((err) => logger.error({ err }, "Speech-to-text could not start; recordings will fail until it does"));
  });
}

main().catch((err) => {
  logger.error({ err }, "Kairos API failed to start");
  process.exit(1);
});
