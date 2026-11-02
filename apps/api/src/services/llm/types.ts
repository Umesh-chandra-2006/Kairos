// Structured JSON completion: the only primitive the grader consumes.
// Implementations return parsed JSON or throw; callers never see raw text.

export interface ChatJSONRequest {
  system: string;
  user: string;
  temperature?: number;
}

export interface LLMUsage {
  promptTokens: number;
  completionTokens: number;
  /** Cost in USD when the provider reports it; null otherwise. */
  costUsd: number | null;
}

export interface ChatJSONResponse {
  json: unknown;
  usage: LLMUsage | null;
}

export interface ChatJSONProvider {
  readonly name: string;
  readonly modelVersion: string;
  completeJSON(req: ChatJSONRequest): Promise<ChatJSONResponse>;
}
