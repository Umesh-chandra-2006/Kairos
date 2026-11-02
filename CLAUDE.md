# CLAUDE.md

## Project
Kairos v3: one 90-second spoken rep a day that teaches professional English speaking. Interview prep is Course 1.
Source of truth: the PRD in `docs/`. If more than one PRD exists, the v3 PRD ("Speak Well, Daily") wins over v0.2. If code and PRD conflict, follow the PRD and log the conflict in progress.md.

## Current scope: Phase 0 only (4-week retention test)
Build:
- Voice recorder: 90s cap, visible timer, noise check, "retry" instead of a bad grade
- Course 1, first 4 units, ~25 hand-written prompts as seed data (no LLM generation)
- Grader: speech-to-text with word timestamps; delivery stats (wpm, fillers, pauses over 2s) computed deterministically; one LLM call for content and structure; output 3 bands (Needs Work / Solid / Strong) plus one action item, as JSON
- Streak, XP, daily reminder
- Event logging: app open, record, grade, replay

Do NOT build: leagues, friends, payments, multi-judge grading, courses 2 to 5, WhatsApp, TPO or college features, typed answers.

## Rules
- The LLM never measures delivery. Delivery comes from timestamps only.
- Never show a 1 to 10 score. Bands plus one action item only.
- English-only answers; flag non-English with language detection.
- Delete raw audio after 30 days; keep transcript and stats.
- Keep the existing stack. In the first session, inspect the repo and record the actual DB and auth in progress.md (PRD says MySQL/Drizzle + JWT; older notes say MongoDB + Clerk). Do not migrate without asking.
- Work in small, working increments. Run and test before marking anything done.
- No new dependency without a one-line reason in progress.md.
- Ask before destructive actions: dropping tables, deleting files, rewriting git history.
- Never commit secrets. Keys go in `.env`, listed in `.env.example`.

## Session protocol
Start of every session:
1. Read `progress.md` (latest entry), then `tasks.md`. Create either file from the formats below if missing.
2. Continue from the "Next" line of the latest progress entry.

During work:
- Move tasks between sections in `tasks.md` as they start, finish or block.

End of every session, and before stopping for any reason (including context running low):
- Append one entry to `progress.md`.

### progress.md entry (append, newest at bottom, never edit old entries)
```
## YYYY-MM-DD HH:MM
Done: <what changed; files touched>
Decisions: <choice and why, one line each>
Broken/blocked: <what fails or waits on the user; "none" if none>
Next: <the exact next step>
```

### tasks.md
```
## Now
- [ ] task
## Next
- [ ] task
## Blocked
- [ ] task: reason
## Done
- [x] task (YYYY-MM-DD)
```

## Communication
- Concise and precise. No filler, no recaps, no praise, no restating the request.
- Report only: what changed, what is broken, what is next.
- Ask only when blocked on a decision that belongs to the user.
