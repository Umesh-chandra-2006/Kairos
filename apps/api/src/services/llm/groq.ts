import { OpenAICompatibleProvider } from "./openaiCompatible";

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

/**
 * One Groq model. The free plan allows about 8,000 tokens a minute per model,
 * so replies are capped; the gpt-oss models are asked for short reasoning, Qwen for none.
 */
export function groqProvider(apiKey: string, model: string, timeoutMs: number): OpenAICompatibleProvider {
  const extraBody: Record<string, unknown> = { max_completion_tokens: 1500 };
  if (model.includes("gpt-oss")) extraBody.reasoning_effort = "low";
  // Groq's free plan allows Qwen 1,000 output tokens a minute; with thinking on, one answer can pass that and is refused.
  if (model.startsWith("qwen/")) Object.assign(extraBody, { reasoning_effort: "none", max_completion_tokens: 600 });
  return new OpenAICompatibleProvider({ name: "groq", baseURL: GROQ_BASE_URL, apiKey, model, timeoutMs, extraBody });
}
