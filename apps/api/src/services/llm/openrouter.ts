import OpenAI from "openai";
import { getEnv } from "@kairos/config";
import type { ChatJSONProvider, ChatJSONRequest, ChatJSONResponse } from "./types";

export function extractJson(text: string): unknown | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** OpenRouter through the OpenAI SDK. One request per call; no retries here. */
export class OpenRouterProvider implements ChatJSONProvider {
  readonly name = "openrouter";
  readonly modelVersion: string;
  private readonly client: OpenAI;

  constructor(apiKey: string) {
    const env = getEnv();
    this.modelVersion = env.OPENROUTER_MODEL;
    this.client = new OpenAI({
      apiKey,
      baseURL: "https://openrouter.ai/api/v1",
      timeout: env.OPENROUTER_TIMEOUT_MS,
      maxRetries: 0,
    });
  }

  async completeJSON(req: ChatJSONRequest): Promise<ChatJSONResponse> {
    const completion = await this.client.chat.completions.create({
      model: this.modelVersion,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
      temperature: req.temperature ?? 0.2,
    });
    const parsed = extractJson(completion.choices[0]?.message?.content ?? "");
    if (parsed === null || typeof parsed !== "object") {
      throw new Error("Model did not return JSON");
    }
    // OpenRouter adds `cost` (USD) to the usage block; the OpenAI types do not know it.
    const usage = completion.usage as (typeof completion.usage & { cost?: number }) | undefined;
    return {
      json: parsed,
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens ?? 0,
            completionTokens: usage.completion_tokens ?? 0,
            costUsd: typeof usage.cost === "number" ? usage.cost : null,
          }
        : null,
    };
  }
}
