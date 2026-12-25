import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * TEST_DATABASE_URL from the shell, else from the repo-root .env (last line
 * wins, as with dotenv). Only this one value is read from the file.
 */
function testDatabaseUrl(): string | undefined {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env");
  if (!fs.existsSync(envFile)) return undefined;
  let found: string | undefined;
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = /^\s*TEST_DATABASE_URL\s*=\s*(.*)\s*$/.exec(line);
    if (match) found = match[1]!.replace(/^["']|["']$/g, "");
  }
  return found || undefined;
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      // Integration tests run only against a database whose name ends in "_test".
      DATABASE_URL: testDatabaseUrl() ?? "mysql://kairos:kairos@localhost:3307/kairos_test",
      JWT_SECRET: "test-secret-test-secret-test-secret-0000",
      LOG_LEVEL: "silent",
      // Keep test runs independent of the developer's .env choices.
      ASR_PROVIDER: "auto",
      AI_PROVIDER: "auto",
      INVITE_CODES_A: "",
      INVITE_CODES_B: "",
      REGISTRATION_MODE: "open",
    },
  },
});
