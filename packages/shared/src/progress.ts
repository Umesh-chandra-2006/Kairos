import type { LatestTake, PathLesson, PathView, ProgressOverview } from "./types";
import { SKILLS } from "./types";

/** One sentence about change, only once there are enough reps to compare. */
export function trendLine(skills: ProgressOverview["skills"]): string | null {
  const moving = (trend: "up" | "down") => SKILLS.filter((s) => skills[s].trend === trend).join(" and ");
  const up = moving("up");
  const down = moving("down");
  if (up && down) return `Your ${up} is going up. Your ${down} has slipped a little.`;
  if (up) return `Your ${up} is going up.`;
  if (down) return `Your ${down} has slipped a little lately.`;
  return null;
}

/** What the radar is made of, in words. */
export function radarCaption(gradedTakes: number): { title: string | null; text: string } {
  if (gradedTakes === 0) return { title: "Nothing to show yet", text: "Your first graded answer draws this picture." };
  if (gradedTakes <= 2) {
    return {
      title: gradedTakes === 1 ? "A first impression, from 1 answer" : "An early picture, from 2 answers",
      text: "It gets steadier with every answer, up to your last 5.",
    };
  }
  const n = Math.min(gradedTakes, 5);
  return { title: null, text: `Your average over your last ${n} answers. Small bars: each answer, newest on the right.` };
}

/** The newest answer in the course, with the rep it belongs to. */
export function lastAnswer(path: PathView): { lesson: PathLesson; take: LatestTake } | null {
  let last: { lesson: PathLesson; take: LatestTake } | null = null;
  for (const lesson of path.units.flatMap((u) => u.lessons)) {
    if (lesson.latestTake && lesson.latestTake.id > (last?.take.id ?? 0)) last = { lesson, take: lesson.latestTake };
  }
  return last;
}
