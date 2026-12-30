import { OpenAICompatibleProvider } from "./openaiCompatible";

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

/**
 * One Groq model. The free plan allows about 8,000 tokens a minute per model,
 * so replies are capped; the gpt-oss and Qwen models are asked for short reasoning.
 */
export function groqProvider(apiKey: string, model: string, timeoutMs: number): OpenAICompatibleProvider {
  const extraBody: Record<string, unknown> = { max_completion_tokens: 1500 };
  if (model.includes("gpt-oss")) extraBody.reasoning_effort = "low";
  if (model.startsWith("qwen/")) Object.assign(extraBody, { reasoning_effort: "low", reasoning_format: "hidden", max_completion_tokens: 3000 });
  return new OpenAICompatibleProvider({ name: "groq", baseURL: GROQ_BASE_URL, apiKey, model, timeoutMs, extraBody });
}
