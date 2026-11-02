import { describe, expect, it } from "vitest";
import { corsOrigins, loadEnv } from "./env";

const base = {
  DATABASE_URL: "mysql://user:pass@localhost:3307/kairos",
  JWT_SECRET: "0123456789abcdef0123456789abcdef", // exactly 32 characters
};

describe("loadEnv", () => {
  it("applies defaults for optional and unset variables", () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.JWT_ACCESS_TTL).toBe("15m");
    expect(env.AUDIO_RETENTION_DAYS).toBe(30);
    expect(env.NODE_ENV).toMatch(/^(development|test|production)$/);
  });

  it("coerces numeric strings", () => {
    const env = loadEnv({ ...base, PORT: "9000", OPENROUTER_TIMEOUT_MS: "1000", AUDIO_RETENTION_DAYS: "7" });
    expect(env.PORT).toBe(9000);
    expect(env.OPENROUTER_TIMEOUT_MS).toBe(1000);
    expect(env.AUDIO_RETENTION_DAYS).toBe(7);
  });

  it("requires OPENROUTER_API_KEY in production", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production", OPENROUTER_API_KEY: "" })).toThrow(
      /OPENROUTER_API_KEY.*required in production/,
    );
    expect(loadEnv({ ...base, NODE_ENV: "production", OPENROUTER_API_KEY: "sk-x" }).NODE_ENV).toBe("production");
  });

  it("throws a descriptive error when a required variable is missing", () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
  });

  it("throws when JWT_SECRET is shorter than 32 characters", () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: "short" })).toThrow(/at least 32 characters/);
  });
});

describe("corsOrigins", () => {
  it("splits and trims a comma-separated origin list", () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: "http://a.test,  http://b.test ,http://c.test" });
    expect(corsOrigins(env)).toEqual(["http://a.test", "http://b.test", "http://c.test"]);
  });
});
