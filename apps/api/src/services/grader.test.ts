import { describe, expect, it } from "vitest";
import { AppError } from "../lib/http";
import type { DeliveryStats } from "./delivery";
import {
  buildUserPrompt,
  firstAskOnly,
  gradeContentAndStructure,
  GraderUnavailableError,
  gradeSchema,
  heldActionItem,
  llmGradeSchema,
  mergeBands,
  mergeGrade,
  parseLLMGrade,
  tidyActionItem,
} from "./grader";
import { MockLLMProvider } from "./llm/mock";
import { extractJson } from "./llm/openrouter";
import { LLMUnavailableError, type ChatJSONProvider, type ChatJSONRequest } from "./llm/types";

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

  it("drops extra fields such as a score, so no number is ever stored or shown", async () => {
    const llm = fakeLLM({ contentBand: "solid", structureBand: "solid", actionItem: ACTION, score: 7 });
    const { grade } = await gradeContentAndStructure(llm, INPUT);
    expect(grade).toEqual({ contentBand: "solid", structureBand: "solid", actionItem: ACTION });
  });

  it("rejects an action item that gives a score out of 10", async () => {
    const llm = fakeLLM({ contentBand: "solid", structureBand: "solid", actionItem: "This was a 6/10 answer. Next rep, add one number." });
    await expect(gradeContentAndStructure(llm, INPUT)).rejects.toBeInstanceOf(GraderUnavailableError);
  });

  it("passes an accept check to the provider so a chain can skip unusable output", async () => {
    const llm = fakeLLM({ contentBand: "solid", structureBand: "solid", actionItem: ACTION });
    await gradeContentAndStructure(llm, INPUT);
    const accept = llm.calls[0]!.accept!;
    expect(accept({ contentBand: "solid", structureBand: "strong", actionItem: ACTION })).toBe(true);
    expect(accept({ contentBand: "great", structureBand: "strong", actionItem: ACTION })).toBe(false);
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

  it("maps a provider failure to a retryable grader_unavailable error, keeping the reason", async () => {
    await expect(gradeContentAndStructure(fakeLLM(new Error("timeout")), INPUT)).rejects.toMatchObject({
      status: 503,
      code: "grader_unavailable",
      retryable: true,
      reason: "failed",
    });
    await expect(
      gradeContentAndStructure(fakeLLM(new LLMUnavailableError("capacity", "all models busy")), INPUT),
    ).rejects.toMatchObject({ reason: "capacity" });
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

  it("leaves delivery out when it was not measured, and never makes it the weakest", () => {
    expect(mergeGrade({ ...llm, contentBand: "strong" }, stats({ wpm: null, pauses: null }))).toMatchObject({ deliveryBand: null, actionItem: ACTION });
    expect(heldActionItem(stats({ wpm: null, pauses: null }))).toMatch(/on its way/);
  });

  it("outputs exactly 3 bands and one action item, with no score field", () => {
    const merged = mergeGrade(llm, stats());
    expect(Object.keys(merged).sort()).toEqual(["actionItem", "contentBand", "deliveryBand", "structureBand"]);
    expect(gradeSchema.safeParse({ ...merged, score: 8 }).success).toBe(false);
  });
});

describe("no gaps in the action item", () => {
  it("drops an example that is only a gap (rep 9)", () => {
    expect(tidyActionItem("Add your year of study (e.g., [your year]) in the opening sentence.")).toBe("Add your year of study in the opening sentence.");
  });
  it("puts other gaps in plain words, or dots inside a quoted example", () => {
    expect(tidyActionItem("Open with [your degree] before the project.")).toBe("Open with your degree before the project.");
    expect(tidyActionItem('Open with "I am a [your year] student at [college]."')).toBe('Open with "I am a \u2026 student at \u2026."');
  });
  it("leaves code and ordinary asides alone", () => {
    for (const text of ["Say what arr[i] returns when the index is too big.", "Name the result (for example, the time saved) at the end."]) {
      expect(tidyActionItem(text)).toBe(text);
    }
  });
});

describe("one action item", () => {
  it("keeps the first of two instructions (tips from real reps)", () => {
    expect(
      firstAskOnly("Add a clear closing sentence that states what you want to do next, linking it to the role you're applying for, and include a specific detail about one project or internship."),
    ).toBe("Add a clear closing sentence that states what you want to do next, linking it to the role you're applying for.");
    expect(
      firstAskOnly("Include one concrete detail about a specific project (e.g., what you built, its impact or result) and clearly state how that experience leads to the role."),
    ).toBe("Include one concrete detail about a specific project (e.g., what you built, its impact or result).");
  });

  it("leaves a single instruction alone", () => {
    for (const one of [
      "Add a concise closing sentence that explicitly states the role you're targeting and how your experience prepares you for it.",
      "Pick one project and explain what you built.",
      "Say what you built, how you built it, and what changed for the people who used it.",
    ]) {
      expect(firstAskOnly(one)).toBe(one);
    }
  });

  it("keeps the quote marks of an example, and drops only marks around the whole tip", () => {
    const tip = 'Start with one sentence that says who you are, e.g., "I am Umesh, a computer science student."';
    expect(tidyActionItem(tip)).toBe(tip);
    expect(tidyActionItem('"End with one line on why you want this role."')).toBe("End with one line on why you want this role.");
    const both = '"I built this" is a strong opening, so say it before "I am a student."';
    expect(tidyActionItem(both)).toBe(both);
  });

  it("applies to every grade", () => {
    const actionItem = "End with one line on why you want this role at this company, and also mention a number.";
    expect(parseLLMGrade({ contentBand: "solid", structureBand: "solid", actionItem })?.actionItem).toBe(
      "End with one line on why you want this role at this company.",
    );
  });
});

describe("parseLLMGrade", () => {
  it("accepts the spellings free models actually use", () => {
    expect(parseLLMGrade({ content_band: "Needs Work", Structure_Band: "STRONG", action_item: ACTION })).toEqual({
      contentBand: "needs_work",
      structureBand: "strong",
      actionItem: ACTION,
    });
    expect(parseLLMGrade({ content: "needs-work", structure: "solid", action: ACTION })?.contentBand).toBe("needs_work");
  });

  it("rejects anything that is not three usable fields", () => {
    expect(parseLLMGrade(null)).toBeNull();
    expect(parseLLMGrade([1, 2])).toBeNull();
    expect(parseLLMGrade({ contentBand: "solid", structureBand: "solid", actionItem: "Do better." })).toBeNull();
    expect(parseLLMGrade({ contentBand: { band: "solid" }, structureBand: "solid", actionItem: ACTION })).toBeNull();
  });
});

describe("tidyActionItem", () => {
  it("cuts an over-long item at a sentence end, or at a word with a full stop", () => {
    const long = `Next rep, open with your name and degree. ${"Then explain one project in detail with numbers. ".repeat(8)}`;
    const cut = tidyActionItem(long)!;
    expect(cut.length).toBeLessThanOrEqual(280);
    expect(cut.endsWith(".")).toBe(true);
    const words = tidyActionItem(`Next rep ${"say more about the result ".repeat(20)}`)!;
    expect(words.length).toBeLessThanOrEqual(280);
    expect(words.endsWith(".")).toBe(true);
  });

  it("keeps a CGPA like 8.4/10 but drops a grade like 7/10", () => {
    expect(tidyActionItem("Say your CGPA, 8.4/10, in the first sentence.")).toBeTruthy();
    expect(tidyActionItem("I would give this 7 out of 10. Add a number next time.")).toBeNull();
  });
});

describe("mergeBands and heldActionItem", () => {
  it("merges a late content grade with the stored delivery band and instruction", () => {
    const merged = mergeBands({ contentBand: "solid", structureBand: "strong", actionItem: ACTION }, "needs_work", "Slow down.");
    expect(merged).toEqual({ contentBand: "solid", structureBand: "strong", deliveryBand: "needs_work", actionItem: "Slow down." });
  });

  it("gives a held take an instruction that fits its delivery", () => {
    expect(heldActionItem(stats())).toMatch(/feedback on what you said is on its way/);
    expect(heldActionItem(stats({ wpm: 60 }))).toMatch(/60 words a minute/);
  });
});

describe("extractJson", () => {
  it("pulls JSON out of fenced or chatty model output", () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a": 1} thanks')).toEqual({ a: 1 });
    expect(extractJson("no json here")).toBeNull();
    expect(extractJson("{broken")).toBeNull();
  });

  it("ignores reasoning blocks and picks the last object that passes the check", () => {
    const reply = '<think>Maybe {"contentBand": "strong"}? No.</think>Draft: {"x": 1} Final: {"contentBand": "solid", "note": "a } in text"}';
    expect(extractJson(reply)).toEqual({ contentBand: "solid", note: "a } in text" });
    const twice = '{"contentBand": "solid", "ok": true} and then {"other": 1}';
    expect(extractJson(twice, (j) => (j as { ok?: boolean }).ok === true)).toEqual({ contentBand: "solid", ok: true });
  });

  it("finds an object nested in text that is not JSON as a whole", () => {
    expect(extractJson('{example: {"a": 2}}')).toEqual({ a: 2 });
  });
});
