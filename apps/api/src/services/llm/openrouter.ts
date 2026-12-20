import { OpenAICompatibleProvider } from "./openaiCompatible";

export { extractJson } from "./json";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** One OpenRouter model (free models end in ":free"). */
export function openRouterProvider(apiKey: string, model: string, timeoutMs: number): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({ name: "openrouter", baseURL: OPENROUTER_BASE_URL, apiKey, model, timeoutMs });
}
