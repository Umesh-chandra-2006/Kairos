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

/** Placeholder or test secrets that must never sign production tokens. */
const WEAK_SECRET = /change-me|changeme|example|placeholder|test-secret|^(.)\1+$/i;

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    JWT_ACCESS_TTL: z.string().default("15m"),
    JWT_REFRESH_TTL: z.string().default("30d"),

    // --- AI grader: a chain of free OpenAI-compatible providers, tried in order ---
    OPENROUTER_API_KEY: z.string().optional(),
    /** First model tried on OpenRouter. */
    OPENROUTER_MODEL: z.string().default("nvidia/nemotron-3-ultra-550b-a55b:free"),
    /** More OpenRouter models, comma-separated, tried after OPENROUTER_MODEL. */
    OPENROUTER_FALLBACK_MODELS: z.string().default(""),
    /** Requests a day across all OpenRouter models (free plan: 50, or 1000 after buying 10 credits). 0 = no limit. */
    OPENROUTER_DAILY_LIMIT: z.coerce.number().int().min(0).default(50),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().default(30_000),
    GROQ_API_KEY: z.string().optional(),
    /**
     * Groq models, comma-separated, tried after OpenRouter. Empty: Groq grades nothing, and reps wait for OpenRouter.
     * openai/gpt-oss-120b matched 12 of 16 known grades on 2026-12-30, so a model goes here only after passing that test.
     */
    GROQ_MODELS: z.string().default(""),
    GROQ_DAILY_LIMIT_PER_MODEL: z.coerce.number().int().min(0).default(100),
    GROQ_TIMEOUT_MS: z.coerce.number().default(30_000),
    CLOUDFLARE_ACCOUNT_ID: z.string().default(""),
    /** A token that may only use Workers AI. */
    CLOUDFLARE_API_TOKEN: z.string().default(""),
    /** Workers AI models, comma-separated, tried first. Empty: Cloudflare grades nothing. Only models that passed the grading test, as Gemma with thinking did on 2026-12-30 (24 of 24). */
    CLOUDFLARE_MODELS: z.string().default("@cf/google/gemma-4-26b-a4b-it"),
    /** Requests a day across all Workers AI models. 0: only Cloudflare's own limit of 10,000 free neurons a day. */
    CLOUDFLARE_DAILY_LIMIT: z.coerce.number().int().min(0).default(0),
    CLOUDFLARE_TIMEOUT_MS: z.coerce.number().default(240_000),
    /** How often held grades (all providers were at their limit) are retried. */
    HELD_GRADE_RETRY_MINUTES: z.coerce.number().int().positive().default(10),
    /** Where to send "grades are waiting" messages, e.g. https://ntfy.sh/<a long random name>. Empty: no messages. */
    ALERT_URL: z.union([z.literal(""), z.string().url()]).default(""),
    /** Send one when a grade has waited this long. */
    ALERT_HELD_MINUTES: z.coerce.number().int().positive().default(90),
    AI_PROVIDER: z.enum(["auto", "openrouter", "mock"]).default("auto"),

    // --- Speech-to-text ---
    /** verbatim keeps um, uh and repeats (scripts/transcribe_verbatim.py); localwhisper drops them. */
    /** assemblyai: AssemblyAI writes the words, verbatim on this server counts ums and stands in when it fails. */
    ASR_PROVIDER: z.enum(["auto", "localwhisper", "verbatim", "assemblyai", "mock"]).default("auto"),
    ASSEMBLYAI_API_KEY: z.string().optional(),
    /** The European servers: AssemblyAI does not train models on files sent there. Keep it on them. */
    ASSEMBLYAI_BASE_URL: z.string().url().default("https://api.eu.assemblyai.com/v2"),
    /** Past this, the words come from the local model. */
    ASSEMBLYAI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    /** How long to wait for the local model's um count once AssemblyAI has answered. */
    STT_LOCAL_WAIT_MS: z.coerce.number().int().positive().default(20_000),
    /** The Python that has the speech-to-text packages. Empty: the first suitable one on PATH. */
    STT_PYTHON: z.string().default(""),
    WHISPER_MODEL: z.string().default("small"),
    /** CPU threads for speech-to-text; 0 lets the engine decide. */
    STT_THREADS: z.coerce.number().int().min(0).default(0),
    /** Longest a single transcription may take before it is abandoned. */
    STT_TIMEOUT_MS: z.coerce.number().int().positive().default(150_000),
    // Recordings allowed to wait for speech-to-text; past this, new ones get "busy, send it again later".
    STT_MAX_QUEUE: z.coerce.number().int().positive().default(6),
    /** A take is "not English" only when the language detector is at least this sure. */
    STT_NON_ENGLISH_MIN_PROB: z.coerce.number().min(0).max(1).default(0.8),

    AUDIO_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
    /** Where raw audio is stored. Defaults to <repo>/.data/audio. */
    AUDIO_DIR: z.string().optional(),

    // --- Phase 0 cohort ---
    /** Comma-separated invite codes that place a user in cohort group A or B. */
    INVITE_CODES_A: z.string().default(""),
    INVITE_CODES_B: z.string().default(""),
    /** invite: sign-up needs a valid invite code. Default: invite when any code is set, else open. */
    REGISTRATION_MODE: z.preprocess((v) => v || undefined, z.enum(["invite", "open"]).optional()), // docker compose passes an unset one as ""
    /** Uploads a user may make per local day (graded, held and retried together). */
    MAX_TAKES_PER_DAY: z.coerce.number().int().positive().default(15),
    /** Shown for "forgot password" and on the privacy page, e.g. an email address or a WhatsApp number. */
    SUPPORT_CONTACT: z.string().default(""),

    /** Newest phone app people can download, e.g. 3.1.0. Older apps then show "Update available". Raise it only once the new file is published and its link works. */
    LATEST_APP_VERSION: z.string().regex(/^(\d+\.\d+\.\d+)?$/, "LATEST_APP_VERSION looks like 3.1.0").default(""),
    /** SHA-256 of that release's Kairos.apk. The app installs an update only if the download matches; empty: the app opens the download link instead. */
    LATEST_APP_SHA256: z.string().regex(/^([0-9a-fA-F]{64})?$/, "LATEST_APP_SHA256 is 64 hex characters").default(""),

    LOG_LEVEL: z.string().default("info"),
    PORT: z.coerce.number().default(4000),
    CORS_ORIGINS: z.string().default("http://localhost:5173"),
  })
  .superRefine((data, ctx) => {
    if (data.ASR_PROVIDER === "assemblyai" && !data.ASSEMBLYAI_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["ASSEMBLYAI_API_KEY"], message: "ASSEMBLYAI_API_KEY is required when ASR_PROVIDER=assemblyai" });
    }
    if (data.NODE_ENV !== "production") return;
    if (data.OPENROUTER_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["OPENROUTER_API_KEY"],
        message: "OpenRouter is not allowed in production: its free Nemotron logs answers and must not get personal data, and the pilot uses no paid models",
      });
    }
    const cloudflare = data.CLOUDFLARE_ACCOUNT_ID && data.CLOUDFLARE_API_TOKEN && splitList(data.CLOUDFLARE_MODELS).length > 0;
    const groq = data.GROQ_API_KEY && splitList(data.GROQ_MODELS).length > 0;
    if (!cloudflare && !groq) {
      ctx.addIssue({
        code: "custom",
        path: ["CLOUDFLARE_MODELS"],
        message: "An AI grader is required in production: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN and CLOUDFLARE_MODELS, or GROQ_API_KEY and GROQ_MODELS",
      });
    }
    if (WEAK_SECRET.test(data.JWT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message: "JWT_SECRET is a placeholder; generate a random one for production",
      });
    }
    if (data.AI_PROVIDER === "mock" || data.ASR_PROVIDER === "mock") {
      ctx.addIssue({
        code: "custom",
        path: ["AI_PROVIDER"],
        message: "Mock grading or speech-to-text is not allowed in production",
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
  return splitList(env.CORS_ORIGINS);
}

/** Splits a comma-separated env value into trimmed, non-empty items. */
export function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Invite-only unless set otherwise, as soon as any invite code exists. */
export function registrationMode(env: Env): "invite" | "open" {
  if (env.REGISTRATION_MODE) return env.REGISTRATION_MODE;
  return splitList(env.INVITE_CODES_A).length + splitList(env.INVITE_CODES_B).length > 0 ? "invite" : "open";
}
