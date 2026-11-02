// Deletes raw audio older than AUDIO_RETENTION_DAYS. The API also runs this
// every 6 hours; this script is for a manual or cron run.
// Usage: pnpm --filter @kairos/api audio:purge
import "@kairos/config";
import { closeDb, getDb } from "@kairos/db/client";
import { deleteExpiredAudio } from "../src/services/audioRetention";

const result = await deleteExpiredAudio(getDb());
await closeDb();
console.log(`Deleted raw audio for ${result.deleted} take(s)`);
