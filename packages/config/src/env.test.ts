import { describe, expect, it } from "vitest";
import { corsOrigins, loadEnv, registrationMode, splitList } from "./env";

// loadEnv reads process.env (and so the developer's .env) under these values;
// the ones the tests depend on are pinned here so the tests do not.
const base = {
  DATABASE_URL: "mysql://user:pass@localhost:3307/kairos",
  JWT_SECRET: "0123456789abcdef0123456789abcdef", // exactly 32 characters
  OPENROUTER_API_KEY: "",
  GROQ_API_KEY: "",
  GROQ_MODELS: "",
  CLOUDFLARE_ACCOUNT_ID: "",
  CLOUDFLARE_API_TOKEN: "",
  CLOUDFLARE_MODELS: "",
  AI_PROVIDER: "auto",
  ASR_PROVIDER: "auto",
  INVITE_CODES_A: "",
  INVITE_CODES_B: "",
  REGISTRATION_MODE: undefined,
  PORT: undefined,
  AUDIO_RETENTION_DAYS: undefined,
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

  it("needs a grader in production: Cloudflare with an account, a token and a model, or Groq", () => {
    const prod = { ...base, NODE_ENV: "production" };
    const cloudflare = { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_MODELS: "a-model" };
    expect(() => loadEnv(prod)).toThrow(/AI grader is required in production/);
    expect(loadEnv({ ...prod, ...cloudflare }).NODE_ENV).toBe("production");
    for (const key of Object.keys(cloudflare)) expect(() => loadEnv({ ...prod, ...cloudflare, [key]: "" })).toThrow(/AI grader/);
  });

  it("refuses OpenRouter in production even next to a good grader, so no answer reaches the free Nemotron", () => {
    const prod = { ...base, NODE_ENV: "production", GROQ_API_KEY: "gsk-x", GROQ_MODELS: "a-model", OPENROUTER_API_KEY: "sk-x" };
    expect(() => loadEnv(prod)).toThrow(/OpenRouter is not allowed in production/);
    expect(() => loadEnv({ ...prod, OPENROUTER_MODEL: "some/other-model" })).toThrow(/OpenRouter is not allowed/);
  });

  it("needs a key for AssemblyAI, and uses its European servers", () => {
    expect(() => loadEnv({ ...base, ASR_PROVIDER: "assemblyai", ASSEMBLYAI_API_KEY: "" })).toThrow(/ASSEMBLYAI_API_KEY/);
    const env = loadEnv({ ...base, ASR_PROVIDER: "assemblyai", ASSEMBLYAI_API_KEY: "key", ASSEMBLYAI_BASE_URL: undefined });
    expect(env.ASSEMBLYAI_BASE_URL).toBe("https://api.eu.assemblyai.com/v2");
  });

  it("accepts Groq as the grader in production", () => {
    expect(loadEnv({ ...base, NODE_ENV: "production", OPENROUTER_API_KEY: "", GROQ_API_KEY: "gsk-x", GROQ_MODELS: "a-model" }).GROQ_API_KEY).toBe("gsk-x");
  });

  it("uses no Groq model unless one is named, so a Groq key alone cannot grade", () => {
    expect(loadEnv({ ...base, GROQ_API_KEY: "gsk-x", GROQ_MODELS: undefined }).GROQ_MODELS).toBe("");
    expect(() => loadEnv({ ...base, NODE_ENV: "production", GROQ_API_KEY: "gsk-x", GROQ_MODELS: "" })).toThrow(/GROQ_MODELS/);
  });

  it("refuses placeholder JWT secrets and mock providers in production", () => {
    const prod = { ...base, NODE_ENV: "production", GROQ_API_KEY: "gsk-x", GROQ_MODELS: "a-model" };
    expect(() => loadEnv({ ...prod, JWT_SECRET: "change-me-generate-a-48-byte-random-hex-string" })).toThrow(/placeholder/);
    expect(() => loadEnv({ ...prod, JWT_SECRET: "a".repeat(40) })).toThrow(/placeholder/);
    expect(() => loadEnv({ ...prod, AI_PROVIDER: "mock" })).toThrow(/not allowed in production/);
    expect(() => loadEnv({ ...prod, ASR_PROVIDER: "mock" })).toThrow(/not allowed in production/);
    // Development keeps working with a placeholder and mocks.
    expect(loadEnv({ ...base, JWT_SECRET: "change-me-generate-a-48-byte-random-hex-string", AI_PROVIDER: "mock" }).AI_PROVIDER).toBe("mock");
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
    expect(splitList(" , x,, y ")).toEqual(["x", "y"]);
  });
});

describe("registrationMode", () => {
  it("is invite-only once any invite code exists, unless set explicitly", () => {
    expect(registrationMode(loadEnv({ ...base, INVITE_CODES_A: "", INVITE_CODES_B: "" }))).toBe("open");
    expect(registrationMode(loadEnv({ ...base, INVITE_CODES_A: "", INVITE_CODES_B: "CSE25" }))).toBe("invite");
    expect(registrationMode(loadEnv({ ...base, INVITE_CODES_A: "X", REGISTRATION_MODE: "open" }))).toBe("open");
    // How docker compose passes a setting that is left empty.
    expect(registrationMode(loadEnv({ ...base, INVITE_CODES_A: "X", REGISTRATION_MODE: "" }))).toBe("invite");
  });
});
