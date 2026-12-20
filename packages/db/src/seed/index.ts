import "@kairos/config";
import { closeDb, getDb } from "../client";
import { seedCourse1 } from "./course1";

const result = await seedCourse1(getDb());
await closeDb();
console.log(
  result.created
    ? `Seeded Course 1 (id ${result.courseId})`
    : `Course 1 is up to date (${result.updated} updated, ${result.added} added)`,
);
