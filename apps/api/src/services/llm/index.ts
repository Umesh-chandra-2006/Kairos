import { getEnv } from "@kairos/config";
import { logger } from "../../lib/logger";
import { MockLLMProvider } from "./mock";
import { OpenRouterProvider } from "./openrouter";
import type { ChatJSONProvider } from "./types";

export * from "./types";

let cached: ChatJSONProvider | null = null;

/**
 * auto: OpenRouter when a key is set; otherwise the mock in test and
 * development (with a warning). Production requires the key (enforced by the
 * env schema), so real users never get mock grades.
 */
export function getLLMProvider(): ChatJSONProvider {
  if (cached) return cached;
  const env = getEnv();
  if (env.AI_PROVIDER === "mock" || (env.AI_PROVIDER === "auto" && env.NODE_ENV === "test")) {
    cached = new MockLLMProvider();
  } else if (env.OPENROUTER_API_KEY) {
    cached = new OpenRouterProvider(env.OPENROUTER_API_KEY);
  } else if (env.AI_PROVIDER === "auto" && env.NODE_ENV === "development") {
    logger.warn({}, "OPENROUTER_API_KEY is not set; using the mock grader. Content and structure bands are fake.");
    cached = new MockLLMProvider();
  } else {
    throw new Error("OPENROUTER_API_KEY is required for the LLM grader");
  }
  return cached;
}

/** Tests may inject a provider; pass null to reset. */
export function setLLMProvider(provider: ChatJSONProvider | null): void {
  cached = provider;
}
