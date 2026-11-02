import { defineConfig } from "drizzle-kit";

// `generate` only diffs the schema and needs no connection; the URL is used
// by drizzle-kit commands that talk to the database.
export default defineConfig({
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "mysql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "mysql://kairos:kairos@localhost:3307/kairos",
  },
  strict: true,
  verbose: true,
});
