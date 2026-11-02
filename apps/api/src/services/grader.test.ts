import { describe, expect, it } from "vitest";
import { AppError } from "../lib/http";
import type { DeliveryStats } from "./delivery";
import { buildUserPrompt, gradeContentAndStructure, gradeSchema, llmGradeSchema, mergeGrade } from "./grader";
import { MockLLMProvider } from "./llm/mock";
import { extractJson } from "./llm/openrouter";
import type { ChatJSONProvider, ChatJSONRequest } from "./llm/types";

const INPUT = {
  unitSkill: "Tell me about yourself",
  rubric: "Content: ...\nStructure: ...",
  prompt: "Tell me about yourself.",
  transcript: "I am a final year student",
};

const ACTION = "Next rep, start with one line on who you are now.";

function fakeLLM(json: unknown): ChatJSONProvider & { calls: ChatJSONRequest[] } {
  const calls: ChatJSONRequest[] = [];
  return {
    name: "fake",
    modelVersion: "fake@1",
    calls,
    async completeJSON(req) {
      calls.push(req);
      if (json instanceof Error) throw json;
      return { json, usage: null };
    },
  };
}

function stats(overrides: Partial<DeliveryStats> = {}): DeliveryStats {
  return { durationSec: 60, wordCount: 140, wpm: 140, fillers: 0, pauses: 0, longestPauseMs: 0, ...overrides };
}

describe("gradeContentAndStructure", () => {
  it("makes exactly one LLM call and returns the validated bands", async () => {
    const llm = fakeLLM({ contentBand: "solid", structureBand: "needs_work", actionItem: ACTION });
    const { grade } = await gradeContentAndStructure(llm, INPUT);
    expect(llm.calls).toHaveLength(1);
    expect(grade).toEqual({ contentBand: "solid", structureBand: "needs_work", actionItem: ACTION });
  });

  it("sends the rubric and transcript, and tells the model not to judge delivery", async () => {
    const llm = fakeLLM({ contentBand: "solid", structureBand: "solid", actionItem: ACTION });
    await gradeContentAndStructure(llm, INPUT);
    expect(llm.calls[0]!.user).toContain("<transcript>\nI am a final year student\n</transcript>");
    expect(llm.calls[0]!.user).toContain(INPUT.rubric);
    expect(llm.calls[0]!.system).toMatch(/do NOT judge delivery/i);
    expect(llm.calls[0]!.system).not.toMatch(/1.?(to|-).?10/);
  });

  it("rejects output that carries a numeric score", async () => {
    const llm = fakeLLM({ contentBand: "solid", structureBand: "solid", actionItem: ACTION, score: 7 });
    await expect(gradeContentAndStructure(llm, INPUT)).rejects.toMatchObject({ code: "grader_unavailable" });
  });

  it("rejects unknown bands, missing fields and empty action items", async () => {
    for (const bad of [
      { contentBand: "good", structureBand: "solid", actionItem: ACTION },
      { contentBand: "solid", actionItem: ACTION },
      { contentBand: "solid", structureBand: "solid", actionItem: "" },
      { contentBand: 8, structureBand: 6, actionItem: ACTION },
    ]) {
      await expect(gradeContentAndStructure(fakeLLM(bad), INPUT)).rejects.toBeInstanceOf(AppError);
    }
  });

  it("maps a provider failure to a retryable grader_unavailable error", async () => {
    await expect(gradeContentAndStructure(fakeLLM(new Error("timeout")), INPUT)).rejects.toMatchObject({
      status: 503,
      code: "grader_unavailable",
      retryable: true,
    });
  });

  it("works with the deterministic mock provider", async () => {
    const { grade } = await gradeContentAndStructure(new MockLLMProvider(), INPUT);
    expect(llmGradeSchema.safeParse(grade).success).toBe(true);
    expect(buildUserPrompt(INPUT)).toContain("Unit: Tell me about yourself");
  });
});

describe("mergeGrade", () => {
  const llm = { contentBand: "solid", structureBand: "strong", actionItem: ACTION } as const;

  it("takes the delivery band from the stats, not from the LLM", () => {
    expect(mergeGrade(llm, stats()).deliveryBand).toBe("strong");
    expect(mergeGrade(llm, stats({ wpm: 60 })).deliveryBand).toBe("needs_work");
  });

  it("uses the LLM action item when content or structure is the weakest", () => {
    expect(mergeGrade(llm, stats()).actionItem).toBe(ACTION);
    expect(mergeGrade({ ...llm, contentBand: "needs_work" }, stats({ wpm: 60 })).actionItem).toBe(ACTION);
  });

  it("uses the deterministic delivery instruction when delivery is strictly the weakest", () => {
    const merged = mergeGrade(llm, stats({ wpm: 60 }));
    expect(merged.actionItem).toMatch(/60 words a minute/);
  });

  it("outputs exactly 3 bands and one action item, with no score field", () => {
    const merged = mergeGrade(llm, stats());
    expect(Object.keys(merged).sort()).toEqual(["actionItem", "contentBand", "deliveryBand", "structureBand"]);
    expect(gradeSchema.safeParse({ ...merged, score: 8 }).success).toBe(false);
  });
});

describe("extractJson", () => {
  it("pulls JSON out of fenced or chatty model output", () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a": 1} thanks')).toEqual({ a: 1 });
    expect(extractJson("no json here")).toBeNull();
    expect(extractJson("{broken")).toBeNull();
  });
});
