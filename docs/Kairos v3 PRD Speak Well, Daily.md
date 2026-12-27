# Kairos v3 PRD: Speak Well, Daily

Oct 10, 2026 · @Umesh

## Overview

Kairos v3 teaches people to speak well, out loud, in professional English, through one 90-second spoken rep a day. Interview prep is no longer the product; it is Course 1, the door students walk in through.

v2 was a seasonal interview tool, and seasonal tools lose their best users the day those users get placed. v3 targets a skill that is never finished: speaking clearly in interviews, then in standups, client calls, presentations and appraisals.

The one bet this PRD makes: **people will keep speaking daily when no interview is coming.** Phase 0 tests that bet in 4 weeks before anything else gets built.

## Why this shape

Streaks and leagues only work on top of three foundations. v2 had none of them; v3 is designed to have all three.

| Duolingo foundation | v2 (interview prep) | v3 (speak well, daily) |
| --- | --- | --- |
| Skill never ends | Ends at placement | Interviews, then work, then leadership |
| Year-round audience | One cohort, one season | Students, freshers, early-career professionals |
| Low-stakes, game-like | High-anxiety homework | Short easy reps first, hard reps later |
| Cheap infinite content | Scarce company-tagged questions | LLM-generated prompts along a fixed path |
| Medium matches the skill | Typed answers | Spoken answers |

## Target users

Students are the entry point; working professionals are where long-term retention and revenue have to come from.

| Segment | Who | Why they start | Why they stay |
| --- | --- | --- | --- |
| Entry | Pre-final and final year B.Tech students, 20 to 23 | Placement season fear | Visible progress in how they sound |
| Core | Freshers, 0 to 3 years experience | Standups, client calls, first appraisal | Speaking well is now part of the job |
| Expansion | Any English-as-second-language professional | Career growth | Leagues, streaks, harder courses |

## Core loop

One session takes under 3 minutes and always ends with a single thing to try tomorrow.

1. Daily reminder at the user's chosen time
2. Open today's lesson on the path (a prompt from the current unit)
3. Optional 20-second prep: read the prompt, see the unit's tip
4. Record a spoken answer, 90 seconds maximum
5. Grade in 3 bands (Needs Work, Solid, Strong) across content, structure and delivery
6. One "do this next" instruction, plus a replay option to try again
7. XP, streak and league points update; the next lesson unlocks

**Design rules:** never raise the 90-second cap; never show a score without one action item; a noisy recording gets "retry," never a bad grade.

## Courses and learning path

Each course is a path of units; each unit teaches one speaking skill through 5 to 7 daily reps. Only Course 1 ships in Phase 0.

| Course | Who it is for | Example units | Ships in |
| --- | --- | --- | --- |
| 1. Placement Interviews | Final-year students | Tell me about yourself; Explain your project; One CS concept in 90 seconds; HR answers with structure | Phase 0 |
| 2. Explain Your Code | Students and freshers | Walk through a function; Defend a design choice; Debug out loud | Phase 1 |
| 3. Speaking at Work | Freshers | Standup update; Escalating a blocker; Client status call | Phase 2 |
| 4. Presentations and Group Discussions | All | Open strong; Disagree politely; Summarize in 30 seconds | Phase 2 |
| 5. Confident English | Regional-language speakers | Clear pronunciation; Fewer fillers; Simple, structured sentences | Later |

A unit follows a fixed shape: one micro-tip, easy reps, harder reps, a unit check. Prompts are LLM-generated inside a human-written unit template, so content scales without scraping.

## Core features

The honest grader is the product; the game layer is what brings people back to it.

**Voice recorder**

- In-app recording, 90-second cap, visible timer
- Noise check before grading; "too noisy, retry" instead of a bad grade
- English-only answers enforced in the prompt and flagged by language detection (Hinglish transcription is unreliable)

**Honest grader**

- Delivery measured deterministically from the transcript timestamps: words per minute, filler count, long pauses. The LLM never measures delivery
- Content and structure judged by the LLM against the unit's rubric
- Output in 3 bands, never a 1 to 10 number, plus one action item
- Phase 1 adds multi-judge agreement, a human-graded calibration set and blind re-scoring

**Game layer**

- XP per rep, daily streak, 1 streak freeze per week
- Weekly leagues (Phase 1), friends and college groups (Phase 2)
- Unit completion badges; no badges for streak length alone

**Progress**

- Replay: hear your first and latest take on the same unit side by side
- Skill map across delivery, structure and content, updated after every rep
- History of every take with its grade and action item

## Phase 0: 4-week retention test

Phase 0 answers one question: do people keep speaking daily when no interview is coming? About 2 weeks to build, 4 weeks to run, near-zero cost.

**Build only this**

- Voice recorder on the existing mobile app (the web app is the fallback)
- Course 1, first 4 units: about 25 reps, hand-written prompts, no LLM generation yet
- Single-call LLM grader with 3 bands and one action item; delivery stats from transcript timestamps
- Streak, XP and a daily reminder
- Event logging for every open, recording, grade and replay

**Do not build:** leagues, friends, payments, multi-judge grading, courses 2 to 5, WhatsApp.

**Cohort (about 100 people, two groups)**

| Group | Size | Who | What it tells us |
| --- | --- | --- | --- |
| A: Placement | 50 | Final-year students in placement season | Does the daily spoken rep work at all? |
| B: No deadline | 50 | Juniors, plus freshers already working | Does it survive without interview pressure? (the Duolingo question) |

Recruit through your college, your batch groups and your network of working freshers. Same app and course for both groups.

**Metrics and kill gates (decided before launch)**

| Metric | Pass line | If it misses |
| --- | --- | --- |
| D7 retention, voice reps (both groups) | 40% or more | Fix onboarding and the first unit, rerun once |
| D28 retention, Group A | 25% or more | The daily spoken rep is not a habit; stop |
| D28 retention, Group B | 20% or more | Kairos is seasonal; return to the B2B path |
| Days per week with a finished rep, median per active user | 4 or more | Sessions feel like work; shorten and simplify |
| Replay usage | 30% of active users | Progress is not visible enough |
| Grade trust (survey: "the grade felt fair") | 70% agree | Fix the grader before anything else |

**The decision at week 4:** Group B passes, go to Phase 1 (consumer build). Only Group A passes, Kairos is a seasonal product and B2B is the realistic path. Neither passes, shelve or rethink the core rep.

## Technical architecture changes

The existing v0.2 stack stays (React Native and Expo, Node and Express, OpenRouter); v3 adds a voice pipeline and a path model on top.

**New grading flow**

1. Client records audio (16 kHz, compressed) and uploads it
2. Speech-to-text with word timestamps (benchmark 2 to 3 vendors on 100 real student recordings on budget Android phones first)
3. Deterministic delivery stats from timestamps: pace, fillers, pauses over 2 seconds
4. LLM grades content and structure against the unit rubric, returns bands and one action item as JSON
5. Merge into one result; store the transcript and stats; delete raw audio after 30 days

**Data model changes**

```
Course   { id, title, order }
Unit     { id, courseId, order, skill, tip, rubric }
Lesson   { id, unitId, order, promptTemplate }
Take     { id, userId, lessonId, date, transcript, durationSec, wpm, fillers, pauses, contentBand, structureBand, deliveryBand, actionItem }
Progress { userId, courseId, currentUnitId, xp, streak, longestStreak, freezesRemaining }
```

**Open question:** the v0.2 PRD lists MySQL with Drizzle and custom JWT auth; earlier project notes list MongoDB and Clerk. Confirm which is live before Phase 0 work starts.

## Monetization

No payments until Phase 0 retention passes. After that, a Duolingo-style freemium where the free tier is genuinely useful and paid removes limits.

| Tier | Includes | Price (to be tested) |
| --- | --- | --- |
| Free | 1 graded rep per day, Course 1, streak, XP | ₹0 |
| Kairos Plus | Unlimited reps and retries, all courses, detailed delivery breakdown, replay comparisons, streak repair | ₹99 to ₹149 per month, or ₹699 to ₹999 per year |
| Later: Teams | College or company groups with a progress dashboard | Per seat, priced after consumer traction |

Cost check before pricing: each graded rep costs speech-to-text plus one LLM call. Measure the real per-rep cost in Phase 0, then cap free-tier reps so free users stay cheap. India pays little per user, so higher-paying English-learning markets are the long-term revenue lever.

## Metrics, risks and roadmap

D28 retention on spoken reps is the only number that decides whether Kairos can become a Duolingo-style company.

**Success metrics after Phase 0**

| Metric | Target |
| --- | --- |
| D1 retention | 50% or more |
| D7 retention | 40% or more |
| D30 retention | 25% or more |
| Days per week with a finished rep, median per active user | 4 or more |
| Free to Plus conversion (from Phase 1) | 3% or more of monthly actives |

**Risks**

| Risk | Response |
| --- | --- |
| People stop speaking once the novelty fades | Phase 0 kill gates; shorter, easier early reps |
| Grades feel random or flattering | Deterministic delivery stats now; calibration set in Phase 1 |
| Speech-to-text fails on Indian accents or budget phones | Vendor benchmark on real student recordings before Phase 0 launch |
| AI spoken-English apps and Duolingo itself compete directly | Own the professional-speaking niche, not general English; verify competitors before Phase 1 |
| Low willingness to pay in India | Keep free reps cheap; Teams tier and higher-paying markets later |
| Speaking out loud in hostels or offices feels awkward | Whisper-friendly recording, private by default, short reps |

**Out of scope for Phase 0:** typed answers, company-specific question banks, WhatsApp delivery, payments, leagues, courses 2 to 5, any TPO or college sales.

**Roadmap**

&#91;embedded content: roadmap · 3 phases, 2 gates\]

Each phase starts only after the gate before it passes; a missed gate means rethinking, not building more.
