import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

// When bundled for production (CommonJS output), esbuild leaves `import.meta`
// empty, so fall back to walking up from the working directory to the
// pnpm workspace root (the repo root), regardless of where the process starts.
function detectProjectRoot(): string {
  try {
    const detected = path.dirname(fileURLToPath(import.meta.url));
    return path.resolve(detected, "../../..");
  } catch {
    let dir = process.cwd();
    for (;;) {
      if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return process.cwd();
  }
}

const resolvedProjectRoot = detectProjectRoot();

export function getProjectRoot(): string {
  return resolvedProjectRoot;
}

// Load the monorepo-root .env before parsing. dotenv does not override
// variables that are already set in the process environment.
dotenv.config({ path: path.join(resolvedProjectRoot, ".env"), quiet: true });

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    JWT_ACCESS_TTL: z.string().default("15m"),
    JWT_REFRESH_TTL: z.string().default("30d"),
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default("meta-llama/llama-3.1-8b-instruct:free"),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().default(30_000),
    AI_PROVIDER: z.enum(["auto", "openrouter", "mock"]).default("auto"),
    ASR_PROVIDER: z.enum(["auto", "localwhisper", "mock"]).default("auto"),
    WHISPER_MODEL: z.string().default("small"),
    AUDIO_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
    /** Where raw audio is stored. Defaults to <repo>/.data/audio. */
    AUDIO_DIR: z.string().optional(),
    /** Comma-separated invite codes that place a user in cohort group A or B. */
    INVITE_CODES_A: z.string().default(""),
    INVITE_CODES_B: z.string().default(""),
    LOG_LEVEL: z.string().default("info"),
    PORT: z.coerce.number().default(4000),
    CORS_ORIGINS: z.string().default("http://localhost:5173"),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== "production") return;
    if (!data.OPENROUTER_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["OPENROUTER_API_KEY"],
        message: "OPENROUTER_API_KEY is required in production (LLM grader)",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function loadEnv(overrides: Record<string, unknown> = {}): Env {
  const parsed = envSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  cached = parsed.data;
  return parsed.data;
}

export function getEnv(): Env {
  if (!cached) cached = loadEnv();
  return cached;
}

export function corsOrigins(env: Env): string[] {
  return env.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}
