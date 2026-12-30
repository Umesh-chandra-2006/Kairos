import { OpenAICompatibleProvider } from "./openaiCompatible";

export { extractJson } from "./json";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** Paid models only go to companies that keep nothing and do not train on it. Free Nemotron logs what it gets, so asking would leave no one to answer. */
const KEEP_NOTHING = { provider: { zdr: true, data_collection: "deny" } };

export function openRouterExtras(model: string): Record<string, unknown> {
  return model.endsWith(":free") ? {} : KEEP_NOTHING;
}

/** One OpenRouter model (free models end in ":free"). */
export function openRouterProvider(apiKey: string, model: string, timeoutMs: number): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({ name: "openrouter", baseURL: OPENROUTER_BASE_URL, apiKey, model, timeoutMs, extraBody: openRouterExtras(model) });
}
