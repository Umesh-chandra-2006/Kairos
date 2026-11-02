import type { ChatJSONProvider, ChatJSONRequest, ChatJSONResponse } from "./types";

const STRUCTURE_MARKERS = ["first", "then", "next", "finally", "because", "so ", "that is why", "as a result", "in short"];

/**
 * Deterministic grader stand-in for tests and keyless local development.
 * Bands depend only on transcript length and a few signpost words, so the
 * same transcript always gets the same result.
 */
export class MockLLMProvider implements ChatJSONProvider {
  readonly name = "mock";
  readonly modelVersion = "mock-llm@1";

  async completeJSON(req: ChatJSONRequest): Promise<ChatJSONResponse> {
    const transcript = /<transcript>([\s\S]*?)<\/transcript>/.exec(req.user)?.[1]?.trim().toLowerCase() ?? "";
    const wordCount = transcript.split(/\s+/).filter(Boolean).length;
    const markers = STRUCTURE_MARKERS.filter((m) => transcript.includes(m)).length;

    const contentBand = wordCount < 40 ? "needs_work" : wordCount < 110 ? "solid" : "strong";
    const structureBand = markers === 0 ? "needs_work" : markers < 3 ? "solid" : "strong";
    return {
      json: {
        contentBand,
        structureBand,
        actionItem: "Next rep, open with one sentence that answers the question directly, then give one specific example.",
      },
      usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
    };
  }
}
