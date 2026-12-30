import { describe, expect, it } from "vitest";
import { COURSE_1_UNITS } from "./course1";

describe("Course 1 seed data", () => {
  it("has the 4 Phase 0 units", () => {
    expect(COURSE_1_UNITS.map((u) => u.skill)).toEqual([
      "Tell me about yourself",
      "Explain your project",
      "One CS concept in 90 seconds",
      "HR answers with structure",
    ]);
  });

  it("has about 25 prompts, 5 to 7 per unit", () => {
    const total = COURSE_1_UNITS.reduce((n, u) => n + u.prompts.length, 0);
    expect(total).toBe(25);
    for (const unit of COURSE_1_UNITS) {
      expect(unit.prompts.length).toBeGreaterThanOrEqual(5);
      expect(unit.prompts.length).toBeLessThanOrEqual(7);
    }
  });

  it("gives every unit a tip, and a rubric with its own line for each band of content and of structure", () => {
    for (const unit of COURSE_1_UNITS) {
      expect(unit.tip.length).toBeGreaterThan(20);
      const lines = unit.rubric.split("\n");
      for (const half of ["Content", "Structure"]) {
        for (const band of ["Needs Work", "Solid", "Strong"]) {
          expect(lines.filter((l) => l.startsWith(`${half}, ${band}: `)), `${unit.skill}: ${half}, ${band}`).toHaveLength(1);
        }
      }
      // Delivery is measured, never judged from the text.
      expect(unit.rubric).not.toMatch(/\b(pace|pauses?|fillers?|delivery)\b/i);
    }
  });

  it("names every prompt in 2 to 5 words, each name once", () => {
    for (const unit of COURSE_1_UNITS) expect(unit.names).toHaveLength(unit.prompts.length);
    const all = COURSE_1_UNITS.flatMap((u) => u.names);
    expect(new Set(all).size).toBe(all.length);
    for (const name of all) {
      expect(name.split(" ").length, name).toBeGreaterThanOrEqual(2);
      expect(name.split(" ").length, name).toBeLessThanOrEqual(5);
    }
  });

  it("has no duplicate prompts", () => {
    const all = COURSE_1_UNITS.flatMap((u) => u.prompts);
    expect(new Set(all).size).toBe(all.length);
  });
});
