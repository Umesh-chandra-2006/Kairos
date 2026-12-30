// Structured JSON completion: the only primitive the grader consumes.
// Implementations return parsed JSON or throw; callers never see raw text.

export interface ChatJSONRequest {
  system: string;
  user: string;
  temperature?: number;
  /**
   * Optional check on the parsed JSON. When the reply holds several JSON
   * objects, the last one that passes is used; a chain of models treats a
   * reply with none that passes like a failed call and tries the next model.
   */
  accept?: (json: unknown) => boolean;
  /** Upper bound for this call, in milliseconds. */
  timeoutMs?: number;
}

export interface LLMUsage {
  promptTokens: number;
  completionTokens: number;
  /** Cost in USD when the provider reports it; null otherwise. */
  costUsd: number | null;
  /** Cloudflare neurons; null for other providers. */
  neurons?: number | null;
}

export interface ChatJSONResponse {
  json: unknown;
  usage: LLMUsage | null;
  /** Which provider and model answered, e.g. "groq:openai/gpt-oss-120b". */
  model?: string;
}

export interface ChatJSONProvider {
  readonly name: string;
  readonly modelVersion: string;
  completeJSON(req: ChatJSONRequest): Promise<ChatJSONResponse>;
}

/**
 * No model could produce a grade right now.
 * - capacity: every model was at its daily or per-minute limit, or out of time.
 * - failed: models answered but with errors or unusable output.
 */
export class LLMUnavailableError extends Error {
  constructor(
    public readonly reason: "capacity" | "failed",
    message: string,
  ) {
    super(message);
    this.name = "LLMUnavailableError";
  }
}
