import { describe, expect, it } from "vitest";
import type { Band } from "@kairos/db/schema";
import { computeSkillMap, type BandRow } from "./skills";

const row = (delivery: Band, structure: Band = delivery, content: Band = delivery): BandRow => ({
  deliveryBand: delivery,
  structureBand: structure,
  contentBand: content,
});
const rows = (...bands: Band[]) => bands.map((b) => row(b));

describe("computeSkillMap", () => {
  it("is empty before the first graded take", () => {
    expect(computeSkillMap([])).toEqual({
      delivery: { band: null, trend: null },
      structure: { band: null, trend: null },
      content: { band: null, trend: null },
      gradedTakes: 0,
    });
  });

  it("tracks each skill separately", () => {
    const map = computeSkillMap([row("strong", "needs_work", "solid")]);
    expect(map.delivery.band).toBe("strong");
    expect(map.structure.band).toBe("needs_work");
    expect(map.content.band).toBe("solid");
    expect(map.gradedTakes).toBe(1);
  });

  it("uses the middle band of the latest 5 takes, lower middle on an even count", () => {
    expect(computeSkillMap(rows("needs_work", "strong")).delivery.band).toBe("needs_work");
    expect(computeSkillMap(rows("needs_work", "solid", "solid", "strong", "strong")).delivery.band).toBe("solid");
    // The oldest take falls out of the window.
    expect(computeSkillMap(rows("needs_work", "needs_work", "needs_work", "strong", "strong", "strong")).delivery.band).toBe("strong");
  });

  it("gives no trend until 3 takes exist before the current window", () => {
    expect(computeSkillMap(rows("solid", "solid", "solid", "solid", "solid", "solid", "solid")).delivery.trend).toBeNull();
    expect(computeSkillMap(rows("solid", "solid", "solid", "solid", "solid", "solid", "solid", "solid")).delivery.trend).toBe("steady");
  });

  it("reports up and down against the previous window", () => {
    const low: Band[] = ["needs_work", "needs_work", "solid"];
    const high: Band[] = ["solid", "strong", "strong", "strong", "solid"];
    expect(computeSkillMap(rows(...low, ...high)).delivery.trend).toBe("up");
    expect(computeSkillMap(rows("strong", "strong", "strong", "solid", "needs_work", "solid", "needs_work", "solid")).delivery.trend).toBe("down");
  });

  it("ignores rows without bands", () => {
    const map = computeSkillMap([{ deliveryBand: null, structureBand: null, contentBand: null }, row("solid")]);
    expect(map.gradedTakes).toBe(1);
    expect(map.delivery.band).toBe("solid");
  });
});
