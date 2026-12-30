import { getEnv, splitList } from "@kairos/config";
import { getDb } from "@kairos/db/client";
import { logger } from "../../lib/logger";
import { DbQuotaStore } from "../llmUsage";
import { GraderChain, type ChainTarget } from "./chain";
import { cloudflareProvider } from "./cloudflare";
import { groqProvider } from "./groq";
import { MockLLMProvider } from "./mock";
import { openRouterProvider } from "./openrouter";
import type { ChatJSONProvider } from "./types";

export * from "./types";

/** The most one grading attempt may take. Nobody waits for it on screen; the slowest test grade took 145 s. */
export const LLM_TOTAL_BUDGET_MS = 250_000;

let cached: ChatJSONProvider | null = null;

/** The free models in the order they are tried: Cloudflare, then Groq. OpenRouter only on a PC without Cloudflare: its free Nemotron logs answers. */
export function chainTargets(): ChainTarget[] {
  const env = getEnv();
  const targets: ChainTarget[] = [];
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) {
    for (const model of splitList(env.CLOUDFLARE_MODELS)) {
      targets.push({
        provider: cloudflareProvider(env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN, model, env.CLOUDFLARE_TIMEOUT_MS),
        quotaKey: "cloudflare",
        dailyLimit: env.CLOUDFLARE_DAILY_LIMIT,
      });
    }
  }
  if (env.OPENROUTER_API_KEY && env.NODE_ENV !== "production" && targets.length === 0) {
    for (const model of [env.OPENROUTER_MODEL, ...splitList(env.OPENROUTER_FALLBACK_MODELS)]) {
      targets.push({
        provider: openRouterProvider(env.OPENROUTER_API_KEY, model, env.OPENROUTER_TIMEOUT_MS),
        quotaKey: "openrouter",
        dailyLimit: env.OPENROUTER_DAILY_LIMIT,
      });
    }
  }
  if (env.GROQ_API_KEY) {
    for (const model of splitList(env.GROQ_MODELS)) {
      targets.push({
        provider: groqProvider(env.GROQ_API_KEY, model, env.GROQ_TIMEOUT_MS),
        quotaKey: `groq:${model}`,
        dailyLimit: env.GROQ_DAILY_LIMIT_PER_MODEL,
      });
    }
  }
  return targets;
}

/**
 * auto: the chain of free models when any key is set; otherwise the mock in
 * test and development (with a warning). Production requires a key and
 * forbids the mock (enforced by the env schema), so real users never get mock grades.
 */
export function getLLMProvider(): ChatJSONProvider {
  if (cached) return cached;
  const env = getEnv();
  const targets = env.AI_PROVIDER === "mock" ? [] : chainTargets();
  if (env.AI_PROVIDER === "mock" || (env.AI_PROVIDER === "auto" && env.NODE_ENV === "test")) {
    cached = new MockLLMProvider();
  } else if (targets.length > 0) {
    cached = new GraderChain(targets, new DbQuotaStore(getDb()), { totalBudgetMs: LLM_TOTAL_BUDGET_MS });
    logger.info({ models: targets.map((t) => `${t.provider.name}:${t.provider.modelVersion}`) }, "AI grader models");
  } else if (env.AI_PROVIDER === "auto" && env.NODE_ENV === "development") {
    logger.warn({}, "No AI grader is set up; using the mock grader. Content and structure bands are fake.");
    cached = new MockLLMProvider();
  } else {
    throw new Error("No AI grader is set up: set CLOUDFLARE_MODELS or GROQ_MODELS with their keys");
  }
  return cached;
}

/** When the graders' free allowance comes back (epoch ms), if that is all that stops grading. */
export function graderAllowanceResetAt(): number | null {
  return cached instanceof GraderChain ? cached.allowanceResetAt() : null;
}

/** Tests may inject a provider; pass null to reset. */
export function setLLMProvider(provider: ChatJSONProvider | null): void {
  cached = provider;
}
