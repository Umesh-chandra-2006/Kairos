// Deletes raw audio older than AUDIO_RETENTION_DAYS. The API also runs this
// every 6 hours; this script is for a manual or cron run.
// Usage: pnpm --filter @kairos/api audio:purge   (server: node apps/api/dist/delete-expired-audio.cjs)
import "@kairos/config";
import { closeDb, getDb } from "@kairos/db/client";
import { deleteExpiredAudio } from "../src/services/audioRetention";
import { logger } from "../src/lib/logger";

async function main(): Promise<void> {
  try {
    const result = await deleteExpiredAudio(getDb());
    console.log(`Deleted raw audio for ${result.deleted} take(s), and ${result.orphans} old file(s) with no take`);
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  logger.error({ err }, "Deleting old audio failed");
  process.exit(1);
});
