import { defineConfig } from "vitest/config";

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
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "mysql://kairos:kairos@localhost:3307/kairos_test",
      JWT_SECRET: "test-secret-test-secret-test-secret-0000",
      LOG_LEVEL: "silent",
    },
  },
});
