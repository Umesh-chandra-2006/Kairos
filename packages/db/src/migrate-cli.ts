import "@kairos/config";
import { closeDb } from "./client";
import { runMigrations } from "./migrate";

await runMigrations();
await closeDb();
console.log("Migrations applied");
