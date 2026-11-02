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

  it("gives every unit a tip and a rubric covering content and structure", () => {
    for (const unit of COURSE_1_UNITS) {
      expect(unit.tip.length).toBeGreaterThan(20);
      expect(unit.rubric).toMatch(/Content:/);
      expect(unit.rubric).toMatch(/Structure:/);
    }
  });

  it("has no duplicate prompts", () => {
    const all = COURSE_1_UNITS.flatMap((u) => u.prompts);
    expect(new Set(all).size).toBe(all.length);
  });
});
