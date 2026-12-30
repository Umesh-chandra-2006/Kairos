import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { extractJson } from "./json";
import type { ChatJSONProvider, ChatJSONRequest, ChatJSONResponse } from "./types";

export interface OpenAICompatibleOptions {
  /** Short provider name used in logs and stored on the take, e.g. "openrouter" or "groq". */
  name: string;
  baseURL: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Extra request fields this provider understands, e.g. { reasoning_effort: "low" }. */
  extraBody?: Record<string, unknown>;
  /** Neurons per million tokens [in, out], for a provider that counts in them. */
  neuronsPerMillion?: [number, number];
  /** For a provider whose errors need translating first. */
  fetch?: typeof fetch;
}

/** One model behind an OpenAI-compatible chat API (Cloudflare, OpenRouter, Groq). One request per call; no retries here. */
export class OpenAICompatibleProvider implements ChatJSONProvider {
  readonly name: string;
  readonly modelVersion: string;
  private readonly client: OpenAI;
  private readonly timeoutMs: number;
  private readonly extraBody: Record<string, unknown>;
  private readonly neuronsPerMillion?: [number, number];

  constructor(opts: OpenAICompatibleOptions) {
    this.name = opts.name;
    this.modelVersion = opts.model;
    this.timeoutMs = opts.timeoutMs;
    this.extraBody = opts.extraBody ?? {};
    this.neuronsPerMillion = opts.neuronsPerMillion;
    this.client = new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL, timeout: opts.timeoutMs, maxRetries: 0, fetch: opts.fetch });
  }

  async completeJSON(req: ChatJSONRequest): Promise<ChatJSONResponse> {
    const body = {
      model: this.modelVersion,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
      temperature: req.temperature ?? 0.2,
      ...this.extraBody,
    } as ChatCompletionCreateParamsNonStreaming;
    const completion = await this.client.chat.completions.create(body, {
      timeout: Math.min(req.timeoutMs ?? this.timeoutMs, this.timeoutMs),
    });
    const choice = completion.choices[0];
    const parsed = extractJson(choice?.message?.content ?? "", req.accept);
    if (parsed === null || typeof parsed !== "object") {
      throw new Error(`Model did not return JSON (finish_reason: ${choice?.finish_reason ?? "none"})`);
    }
    // OpenRouter adds `cost` (USD) to the usage block; the OpenAI types do not know it.
    const usage = completion.usage as (typeof completion.usage & { cost?: number }) | undefined;
    const rate = this.neuronsPerMillion;
    return {
      json: parsed,
      model: `${this.name}:${this.modelVersion}`,
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens ?? 0,
            completionTokens: usage.completion_tokens ?? 0,
            costUsd: typeof usage.cost === "number" ? usage.cost : null,
            ...(rate ? { neurons: ((usage.prompt_tokens ?? 0) * rate[0] + (usage.completion_tokens ?? 0) * rate[1]) / 1e6 } : {}),
          }
        : null,
    };
  }
}

export interface RateLimit {
  /** "day": the daily allowance is used up; "minute": a short burst limit or a busy upstream. */
  scope: "day" | "minute";
  /** How long to leave this model alone, when the provider says. */
  retryAfterMs: number | null;
}

function header(headers: unknown, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
  const value = (headers as Record<string, unknown>)[name];
  return typeof value === "string" ? value : null;
}

/** Reads a 429 from Cloudflare, OpenRouter or Groq. Returns null for any other error. */
export function rateLimitOf(err: unknown): RateLimit | null {
  if (!(err instanceof OpenAI.APIError) || err.status !== 429) return null;
  const text = `${err.message ?? ""} ${JSON.stringify(err.error ?? {})}`.toLowerCase();
  const scope = /per[- ]day|perday|\brpd\b|\btpd\b|daily/.test(text) ? "day" : "minute";

  let retryAfterMs: number | null = null;
  const retryAfter = header(err.headers, "retry-after");
  if (retryAfter && /^\d+(\.\d+)?$/.test(retryAfter.trim())) retryAfterMs = Math.ceil(Number(retryAfter) * 1000);
  // OpenRouter sends the reset time as epoch milliseconds.
  const reset = header(err.headers, "x-ratelimit-reset");
  if (retryAfterMs === null && reset && /^\d{12,}$/.test(reset.trim())) {
    retryAfterMs = Math.max(0, Number(reset) - Date.now());
  }
  return { scope, retryAfterMs };
}

/** 404: the provider knows no such model, or nobody serves it at the moment. */
export function isNotServedError(err: unknown): boolean {
  return err instanceof OpenAI.APIError && err.status === 404;
}

/** A short, key-free description of a provider error for logs. */
export function describeLLMError(err: unknown): string {
  if (err instanceof OpenAI.APIError) return `HTTP ${err.status ?? "?"}: ${(err.message ?? "").slice(0, 200)}`;
  if (err instanceof Error) return err.message.slice(0, 200);
  return String(err).slice(0, 200);
}
