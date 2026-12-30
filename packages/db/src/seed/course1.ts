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
  /** One short name for each prompt, in the same order. Shown while a rep is still locked. */
  names: string[];
  prompts: string[];
}

export const COURSE_1_TITLE = "Placement Interviews";

export const COURSE_1_UNITS: SeedUnit[] = [
  {
    skill: "Tell me about yourself",
    tip: "Use Present, Past, Future. Say who you are now, then one or two things you have done with real details, then what you want next. End with a clear closing line. For a full answer, aim for 60 to 75 seconds.",
    rubric: [
      "Content points: (1) who they are now, such as degree, year, branch or role; (2) at least one specific thing they have done, with a concrete detail; (3) what they want next, linked to the role or company in the prompt, or to the kind of work they want if the prompt names none.",
      "A point is missing if it is not said, or is said only in general words. College projects, courses, events and internships count equally. Do not judge the name of the college, company or town.",
      "Content, Needs Work: point 2 is missing, or two or more points are missing. Example: only name, town, family and hobbies.",
      "Content, Solid: point 2 is there, but point 1 or point 3 is missing.",
      "Content, Strong: all three points are there.",
      "Structure points: (1) the first sentence is direct and about the speaker's studies or work (a short greeting before it is fine); (2) the order is easy to follow, such as present, past, future; (3) it ends with a clear closing line, which can be what they want next.",
      "Structure, Needs Work: point 2 is missing, so the answer jumps around.",
      "Structure, Solid: point 2 is there, but point 1 or point 3 (or both) is missing.",
      "Structure, Strong: all three points are there.",
    ].join("\n"),
    names: [
      "Three-sentence introduction",
      "The first question",
      "Skip the backstory",
      "Match the company",
      "Resume walkthrough",
      "Unit check: your best introduction",
    ],
    prompts: [
      "Introduce yourself in three sentences: who you are now, one thing you have built or done, and what you want to do next.",
      "Tell me about yourself. Imagine this is the first question in a campus interview for a software role.",
      "Tell me about yourself, but do not talk about your family, your hometown or your school days. Talk only about your studies, what you have built or learned, and what you want next.",
      "You are in an interview at a company that builds payment apps. Tell me about yourself, and choose details that fit this company.",
      "Walk me through your resume. Start with who you are now, pick only the two or three things that matter most, and end with what you want next.",
      "Unit check. The interviewer says: \"So, tell me about yourself.\" Give your best answer, with a clear opening line and a clear closing line.",
    ],
  },
  {
    skill: "Explain your project",
    tip: "Problem, what you built, your part, result. Say the problem in one plain sentence before you name any technology.",
    rubric: [
      "Content points depend on the prompt. Grade only the points for the prompt that was asked.",
      "Whole project: (1) the problem; (2) what was built; (3) what the speaker personally did; (4) a result, number or lesson.",
      "Only the problem: (1) what the problem is; (2) who has it; (3) why it matters to them.",
      "Only the speaker's part: (1) one thing they built or decided; (2) how they did it; (3) the result.",
      "Hardest problem: (1) what the problem was; (2) what the speaker did about it; (3) the result or lesson.",
      "Two more weeks: (1) what is missing now; (2) the change; (3) how it would help.",
      "A point is missing if it is not said, or is said only in general words. If the prompt asks for a non-technical listener, a point explained only in technical terms is also missing. Small college or personal projects count the same as big ones.",
      "Content, Needs Work: two or more points are missing, or the answer is mostly a list of technologies.",
      "Content, Solid: exactly one point is missing.",
      "Content, Strong: all the points for the prompt are there.",
      "Structure points: (1) it starts with the main point, and for the whole project the problem comes before any technology name; (2) the order is easy to follow; (3) it ends on a clear final point, such as the result, lesson or benefit, instead of trailing off.",
      "Structure, Needs Work: point 2 is missing, so the answer jumps around.",
      "Structure, Solid: point 2 is there, but point 1 or point 3 (or both) is missing.",
      "Structure, Strong: all three points are there.",
    ].join("\n"),
    names: [
      "The problem you solved",
      "Your project, from zero",
      "Your own part",
      "No technical words",
      "The hardest problem",
      "Two more weeks",
      "Unit check: your proudest project",
    ],
    prompts: [
      "In two or three sentences: what problem does your main project solve, who has that problem, and why does it matter to them? A small college or personal project is fine.",
      "Explain your main project to me. I am a technical interviewer and I have not seen your resume.",
      "What was your own part in your main project? Describe one thing you built or decided yourself, how you did it, and what the result was.",
      "Explain your main project to someone who is not technical, like an HR manager. Use simple words and no technical terms.",
      "What was the hardest problem you faced in your main project, and what did you do about it? End with the result or what you learned.",
      "If you had two more weeks on your main project, what one thing would you change or add? Say what is missing now and how your change would help.",
      "Unit check. \"Tell me about a project you are proud of.\" Cover the problem, what you built, your part and the result.",
    ],
  },
  {
    skill: "One CS concept in 90 seconds",
    tip: "Define it in one sentence, give one everyday example, then say when you would use it. If you are comparing two things, start with the main difference. End with a one-line summary.",
    rubric: [
      "Content points depend on the prompt. Grade only the points for the prompt that was asked.",
      "One concept: (1) a correct definition; (2) one example or comparison that fits; (3) when or why it is used, or a trade-off.",
      "Comparing two things: (1) what each one is; (2) the main difference; (3) when to choose one, or one example that shows the difference.",
      "What happens when you open a website: (1) the browser finds the server's address (DNS); (2) the browser sends a request and the server replies; (3) the browser shows the page.",
      "A point is missing if it is not said, or is too unclear to check. Do not count a word that looks like a speech-to-text error as a mistake.",
      "Content, Needs Work: the main idea is wrong, or two or more points are missing.",
      "Content, Solid: the main idea is correct, but one point is missing or there is a small factual mistake (or both).",
      "Content, Strong: all three points are there, with no factual mistakes.",
      "Structure points: (1) it opens with the definition, the main difference or the first step; (2) the order is easy to follow and it stays on the question; (3) it ends with a one-line summary.",
      "Structure, Needs Work: point 2 is missing, so the answer jumps around or moves to other topics.",
      "Structure, Solid: point 2 is there, but point 1 or point 3 (or both) is missing.",
      "Structure, Strong: all three points are there.",
    ].join("\n"),
    names: [
      "APIs for a friend",
      "Arrays or linked lists",
      "Why indexes are fast",
      "From address to page",
      "Processes and threads",
      "Unit check: your own concept",
    ],
    prompts: [
      "What is an API? Explain it as if you are talking to a friend who does not code.",
      "What is the difference between an array and a linked list? Say when you would pick each one.",
      "What is a database index, and why can it make a query faster?",
      "Explain what happens when you type a website address in your browser and press Enter. Keep it to the main steps.",
      "What is the difference between a process and a thread? Give one example, and say when you would choose threads.",
      "Unit check. Pick one concept you know well that was not in this unit (for example recursion, hashing or a stack). Give the definition, one example and when to use it.",
    ],
  },
  {
    skill: "HR answers with structure",
    tip: "For a story, use STAR: Situation and Task in one line each, then Action, then Result. Make Action the longest part, and say \"I\", not \"we\". For other questions, answer first, then give an example. Stories from college, a project or home are fine.",
    rubric: [
      "Content points depend on the prompt. Grade only the points for the prompt that was asked.",
      "Story (teamwork, failure, conflict): (1) one specific real situation; (2) what the speaker personally did; (3) the result or what they learned.",
      "Strength: (1) one clear strength; (2) a specific situation where they used it; (3) the result.",
      "Weakness: (1) one real weakness, not a strength in disguise such as \"I work too hard\"; (2) an example of when it caused a problem; (3) something specific they are doing to improve.",
      "Why hire you: (1) one reason with an example; (2) a second reason with an example; (3) a link between the reasons and the job.",
      "A point is missing if it is not said, or is said only in general words. Examples from college, home, volunteering or work count equally.",
      "Content, Needs Work: two or more points are missing, or a story does not say what the speaker did.",
      "Content, Solid: exactly one point is missing, and a story does say what the speaker did.",
      "Content, Strong: all three points are there.",
      "Structure points: (1) a story opens with a short situation, and any other answer opens with a direct answer; (2) the order is easy to follow, and in a story the setup is not longer than the action; (3) it ends on a clear final point, such as the result, lesson, next step or link to the job.",
      "Structure, Needs Work: point 2 is missing, so the answer jumps around or is mostly setup.",
      "Structure, Solid: point 2 is there, but point 1 or point 3 (or both) is missing.",
      "Structure, Strong: all three points are there.",
    ].join("\n"),
    names: [
      "Working in a team",
      "A strength, with proof",
      "An honest weakness",
      "Learning from a mistake",
      "Why hire you",
      "Unit check: handling a disagreement",
    ],
    prompts: [
      "Tell me about a time you worked in a team. Start with one line about the situation, then say what you did yourself.",
      "What is one of your strengths? Give one real example that proves it, and say what the result was.",
      "What is one of your weaknesses? Give one example of when it caused a problem, and say what you are doing to improve.",
      "Tell me about a time you failed or made a mistake. What did you do next?",
      "Think of a job you want. Why should we hire you for it? Give two reasons, each with a short example.",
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
        const name = unit.names[l]!;
        if (!lesson) {
          await tx.insert(lessons).values({ unitId: unitRow.id, order: l + 1, name, promptTemplate });
          if (!created) added++;
        } else if (lesson.promptTemplate !== promptTemplate || lesson.name !== name) {
          await tx.update(lessons).set({ name, promptTemplate }).where(eq(lessons.id, lesson.id));
          updated++;
        }
      }
    }
    return { courseId, created, updated, added };
  });
}
