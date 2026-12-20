import { and, eq } from "drizzle-orm";
import type { DB } from "../client";
import { courses, lessons, units } from "../schema";

/**
 * Course 1, units 1 to 4. Hand-written for Phase 0 (no LLM generation).
 * Each unit follows the PRD shape: one micro-tip, easy reps, harder reps,
 * and a unit check as the last prompt.
 */
export interface SeedUnit {
  skill: string;
  tip: string;
  rubric: string;
  prompts: string[];
}

export const COURSE_1_TITLE = "Placement Interviews";

export const COURSE_1_UNITS: SeedUnit[] = [
  {
    skill: "Tell me about yourself",
    tip: "Use Present, Past, Future. One line on who you are now, two on what you have done, one on what you want next. Stop at 60 to 75 seconds.",
    rubric: [
      "Content: says who they are now (degree, year, branch or role); gives one or two specific things they have done (a project, internship or result, with a concrete detail); says what they want next and links it to the role.",
      "Structure: follows a clear order (present, past, future, or another order that is easy to follow); opens with a direct first sentence, not a greeting that runs long; ends with a closing line instead of trailing off.",
      "Needs Work: a list of biodata facts (name, town, family, hobbies) with no specifics, or no clear order.",
      "Solid: clear order and at least one specific detail, but generic in places or missing the closing line.",
      "Strong: clear order, specific details, relevant to the role, and a clean closing line.",
    ].join("\n"),
    prompts: [
      "Introduce yourself in three sentences: who you are now, one thing you have built or done, and what you want to do next.",
      "Tell me about yourself. Imagine this is the first question in a campus interview for a software role.",
      "Tell me about yourself, but do not mention your school, your family or your hometown. Talk only about your work and what you want next.",
      "Tell me about yourself for a company that builds payment apps. Change your answer so it fits that company.",
      "Walk me through your resume in 90 seconds. Pick only the three things that matter most.",
      "Unit check. The interviewer says: \"So, tell me about yourself.\" Give your best answer, with a clear opening line and a clear closing line.",
    ],
  },
  {
    skill: "Explain your project",
    tip: "Problem, what you built, your part, result. Say the problem in one plain sentence before you name any technology.",
    rubric: [
      "Content: states the problem the project solves in plain words; says what was built; makes clear what the speaker personally did (not only \"we\"); gives a result, number or lesson.",
      "Structure: problem first, then solution, then own contribution, then result; technology names come after the problem, not before; ends with the result or lesson.",
      "Needs Work: a list of technologies with no problem stated, or it is unclear what the speaker did.",
      "Solid: problem and solution are clear, but own contribution or the result is vague.",
      "Strong: problem, solution, own contribution and result are all clear and in order, in words a non-expert could follow.",
    ].join("\n"),
    prompts: [
      "In two or three sentences, what problem does your main project solve, and who has that problem?",
      "Explain your main project to me. I am a technical interviewer and I have not seen your resume.",
      "What exactly was your part in the project? Describe one thing you built or decided yourself.",
      "Explain your project to someone who is not technical, like an HR manager. Use no jargon.",
      "What was the hardest problem you hit in the project, and how did you solve it?",
      "If you had two more weeks on this project, what would you change or add, and why?",
      "Unit check. \"Tell me about a project you are proud of.\" Cover the problem, what you built, your part and the result.",
    ],
  },
  {
    skill: "One CS concept in 90 seconds",
    tip: "Define it in one sentence, give one everyday example, then say when you would use it. One concept, one example. Do not try to cover everything.",
    rubric: [
      "Content: gives a correct one-sentence definition; gives one concrete example or analogy that fits; says when or why it is used, or a trade-off; has no factual errors.",
      "Structure: definition first, then example, then use; stays on one concept; ends with a summary line.",
      "Needs Work: definition is wrong or missing, or the answer wanders across several topics.",
      "Solid: correct definition and an example, but no use case or trade-off, or the order is loose.",
      "Strong: correct definition, a fitting example, a use case or trade-off, in order, with a summary line.",
    ].join("\n"),
    prompts: [
      "What is an API? Explain it as if you are talking to a friend who does not code.",
      "What is the difference between an array and a linked list? Say when you would pick each one.",
      "What is a database index, and why does it make a query faster?",
      "Explain what happens when you type a website address in your browser and press Enter. Keep it to the main steps.",
      "What is the difference between a process and a thread? Give one example.",
      "Unit check. Pick one concept you know well (for example recursion, hashing, or REST) and explain it in 90 seconds: definition, example, when to use it.",
    ],
  },
  {
    skill: "HR answers with structure",
    tip: "Use STAR. Situation in one line, Task in one line, Action in most of your time, Result at the end. Say \"I\", not \"we\", for the Action.",
    rubric: [
      "Content: answers the question that was asked; describes one specific real situation, not a general opinion; says what the speaker personally did; gives a result or what they learned.",
      "Structure: follows Situation, Task, Action, Result (or a clearly similar order); spends the most time on the action; ends on the result or lesson.",
      "Needs Work: a general opinion with no specific situation, or no action by the speaker.",
      "Solid: a specific situation and action, but the result is missing or the setup takes most of the time.",
      "Strong: a specific situation, clear own action, a result or lesson, in order, with time spent mostly on the action.",
    ].join("\n"),
    prompts: [
      "Tell me about a time you worked in a team. Start with one line about the situation.",
      "What is one of your strengths? Give one real example that proves it.",
      "What is one of your weaknesses, and what are you doing about it?",
      "Tell me about a time you failed or made a mistake. What did you do next?",
      "Why should we hire you? Give two reasons, each with a short example.",
      "Unit check. \"Tell me about a time you faced a conflict or disagreement in a team, and how you handled it.\" Use Situation, Task, Action, Result.",
    ],
  },
];

export interface SeedResult {
  courseId: number;
  /** True when Course 1 did not exist and was inserted. */
  created: boolean;
  /** Units or lessons whose text changed and was updated in place. */
  updated: number;
  /** Units or lessons that were missing and were inserted. */
  added: number;
}

/**
 * Makes Course 1 in the database match COURSE_1_UNITS. Safe to run on every
 * start: a fresh database gets the whole course; an existing one gets edited
 * tips, rubrics and prompts updated in place (matched by unit and lesson
 * order) and new ones added. Nothing is deleted, because takes point at lessons.
 */
export async function seedCourse1(db: DB): Promise<SeedResult> {
  return db.transaction(async (tx) => {
    let created = false;
    let updated = 0;
    let added = 0;

    let [course] = await tx.select().from(courses).where(eq(courses.order, 1));
    if (!course) {
      const [row] = await tx.insert(courses).values({ title: COURSE_1_TITLE, order: 1 }).$returningId();
      course = { id: row!.id, title: COURSE_1_TITLE, order: 1 };
      created = true;
    } else if (course.title !== COURSE_1_TITLE) {
      await tx.update(courses).set({ title: COURSE_1_TITLE }).where(eq(courses.id, course.id));
      updated++;
    }
    const courseId = course.id;

    for (const [u, unit] of COURSE_1_UNITS.entries()) {
      const order = u + 1;
      let [unitRow] = await tx.select().from(units).where(and(eq(units.courseId, courseId), eq(units.order, order)));
      if (!unitRow) {
        const [row] = await tx
          .insert(units)
          .values({ courseId, order, skill: unit.skill, tip: unit.tip, rubric: unit.rubric })
          .$returningId();
        unitRow = { id: row!.id, courseId, order, skill: unit.skill, tip: unit.tip, rubric: unit.rubric };
        if (!created) added++;
      } else if (unitRow.skill !== unit.skill || unitRow.tip !== unit.tip || unitRow.rubric !== unit.rubric) {
        await tx.update(units).set({ skill: unit.skill, tip: unit.tip, rubric: unit.rubric }).where(eq(units.id, unitRow.id));
        updated++;
      }

      const existing = await tx.select().from(lessons).where(eq(lessons.unitId, unitRow.id));
      const byOrder = new Map(existing.map((l) => [l.order, l]));
      for (const [l, promptTemplate] of unit.prompts.entries()) {
        const lesson = byOrder.get(l + 1);
        if (!lesson) {
          await tx.insert(lessons).values({ unitId: unitRow.id, order: l + 1, promptTemplate });
          if (!created) added++;
        } else if (lesson.promptTemplate !== promptTemplate) {
          await tx.update(lessons).set({ promptTemplate }).where(eq(lessons.id, lesson.id));
          updated++;
        }
      }
    }
    return { courseId, created, updated, added };
  });
}
