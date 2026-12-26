import { BANDS, type Band } from "@kairos/db/schema";

/**
 * Skill map (PRD "Progress users can see"): where the user stands on delivery,
 * structure and content, from the bands of their recent graded takes.
 * Bands in, bands out: no number is ever shown.
 */

export const SKILLS = ["delivery", "structure", "content"] as const;
export type Skill = (typeof SKILLS)[number];

/** The current band is the middle band of this many latest takes. */
export const SKILL_WINDOW = 5;
/** A trend needs at least this many takes before the current window. */
export const TREND_MIN_PREVIOUS = 3;
/** Change in the average band position (0 to 2) that counts as a trend. First guess, not tuned. */
export const TREND_THRESHOLD = 0.4;

export type Trend = "up" | "steady" | "down";

export interface SkillView {
  /** Null until the first graded take. */
  band: Band | null;
  /** Null until there is an earlier window to compare with. */
  trend: Trend | null;
}

export interface SkillMap {
  delivery: SkillView;
  structure: SkillView;
  content: SkillView;
  /** Graded takes the map is built from. */
  gradedTakes: number;
}

export interface BandRow {
  deliveryBand: Band | null;
  structureBand: Band | null;
  contentBand: Band | null;
}

const KEY: Record<Skill, keyof BandRow> = {
  delivery: "deliveryBand",
  structure: "structureBand",
  content: "contentBand",
};

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function skillView(positions: number[]): SkillView {
  if (positions.length === 0) return { band: null, trend: null };
  const current = positions.slice(-SKILL_WINDOW);
  const previous = positions.slice(-2 * SKILL_WINDOW, -SKILL_WINDOW);
  // Lower middle on an even count, so one good take does not lift the band.
  const middle = [...current].sort((a, b) => a - b)[Math.floor((current.length - 1) / 2)]!;
  let trend: Trend | null = null;
  if (previous.length >= TREND_MIN_PREVIOUS) {
    const change = mean(current) - mean(previous);
    trend = change >= TREND_THRESHOLD ? "up" : change <= -TREND_THRESHOLD ? "down" : "steady";
  }
  return { band: BANDS[middle]!, trend };
}

/** `rows` are the user's graded takes, oldest first. */
export function computeSkillMap(rows: BandRow[]): SkillMap {
  const graded = rows.filter((r) => r.structureBand && r.contentBand);
  const view = (skill: Skill) => 
    // A rep whose delivery could not be measured says nothing about delivery.
    skillView(graded.flatMap((r) => r[KEY[skill]] ?? []).map((band) => BANDS.indexOf(band)));
  return {
    delivery: view("delivery"),
    structure: view("structure"),
    content: view("content"),
    gradedTakes: graded.length,
  };
}
