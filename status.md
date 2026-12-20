# Kairos v3 status

Last updated: 2026-12-20 11:44. This file is a snapshot of where the project stands. History is in `progress.md`; the task list is in `tasks.md`.

## Where things stand

No work happened between 2026-11-03 and 2026-12-20. A read-only check on 2026-12-20 found the code unchanged since commit `b438514`. Typecheck, tests (without a database) and build all pass. The PRD planned about 2 weeks of build and 4 weeks of cohort run from 2026-10-10; the cohort has not started.

**Take 1 audio will be deleted the next time the API starts:** `apps/api/src/index.ts:17` runs the 30-day audio deletion when the server starts, then every 6 hours (`audioRetention.ts`). Take 1 was recorded on 2026-11-03, so it passed 30 days on 2026-12-03. Its file (`.data/audio/u1/mvzopxtl-65e2b7e9`) is the only real recording, and the speech-to-text comparison needs it. Copy it out of the repo before the next `pnpm dev:api`. The tests do not touch it, because they use a temp folder.

Phase 0 build is written. One real rep completed on web on 2026-11-03: real speech-to-text, real LLM, saved take, XP and streak. Whether its transcript and grade are good is not yet known. The mobile app has never been run. The speech-to-text benchmark is deferred by the user.

**First graded rep (take 1, 53.6s):** Solid, Solid, Solid; 110 wpm, 0 fillers, 0 long pauses. `asrModel` is `faster-whisper:small`; `llmModel` is `openrouter:nvidia/nemotron-3-ultra-550b-a55b:free`. Grading took 74s and used 1,990 completion tokens at $0.

**Open findings:** the user checked the transcript and rejected `faster-whisper:small`: wrong names, missing words and words never said, yet content graded Solid. An Indian-accent test (arXiv 2604.21276) puts `small` at 17.6% WER against 7.2 to 7.8% for the best open models. Proposed comparison on the user's own recordings: Whisper medium, Parakeet TDT 0.6B v3, Qwen3-ASR 1.7B with aligner. The 0 fillers is unconfirmed, since Whisper can drop them. The model is free, so it can be withdrawn or rate limited, as the last one was.

**Fixed:** PyAV 19.0.2 removed the `metadata_errors` argument that faster-whisper 1.2.1 passes to `av.open`, which crashed every transcription. av 15.1.0 is now in the global Python. The `Dockerfile:22` install is unpinned and would likely hit the same crash.

**One Kairos:** the app is `D:\Kairos`, its database is `kairos_v3`, and its PRD is `docs/Kairos v3 PRD Speak Well, Daily.md`. Old folders moved to `D:\Kairos-archive` on 2026-11-03.

| Part | State |
| --- | --- |
| Database (`packages/db`) | Done and tested: schema, one migration, Course 1 seed (4 units, 25 prompts). Dev database is `kairos_v3` on MySQL97 (port 3306), migrated and seeded, with no users or takes yet. Tests use `kairos_test` |
| API (`apps/api`) | Done and tested: auth, onboarding, path, take upload and grading, replay, events, survey, account deletion, 30-day audio deletion, metrics script |
| Shared client (`packages/shared`) | Done and tested |
| Web fallback (`apps/web`) | Written; typecheck and production build pass. 2026-11-03: register, onboarding, recording, upload and result worked in a browser. Replay, settings and survey not yet seen working |
| Mobile app (`apps/mobile`) | Written; typecheck passes and the Android bundle exports; never run on a phone |
| Real speech-to-text | Ran on one real graded rep (2026-11-03); name and some phrases came out wrong; accuracy not measured |
| Real AI grader | Returned one real grade through the app (2026-11-03); not calibrated against human grades |
| Deployment (`Dockerfile`, `deploy/`) | Written; never built or run |
| Speech-to-text benchmark | Deferred by the user; CrisperWhisper dropped for now |

Phase 1 was started on 2026-10-11 in a separate copy, now at `D:\Kairos-archive\Kairos-phase1`, which has its own status file and no git commits.

## Checks at last run

- 2026-12-20: `pnpm -r typecheck` clean in all 6 packages; `pnpm -r test` 83 passed, 14 skipped (the MySQL97 service is stopped and set to start manually, so the end-to-end tests had no database; I did not start it); `pnpm build` passes, and the web bundle hashes match the 2026-10-11 build
- 2026-12-20 tools: Node 22.24.0 (was 22.15), pnpm 10.4.1, Python 3.13.3, faster-whisper 1.2.1, av 15.1.0 (the fix is still in place), ffmpeg 8.0.1. Only the `small` Whisper model is downloaded
- 2026-12-20: OpenRouter's public model list still shows `nvidia/nemotron-3-ultra-550b-a55b:free` at $0, with no expiry date
- `pnpm -r test` (2026-11-01, `kairos_test` on MySQL 9.7, `TEST_DATABASE_URL` set in the shell): 97 of 97. These still use mock speech-to-text and a mock LLM
- Built server smoke-tested with mock providers: register, onboarding, path, graded upload, replay, audio download, events, metrics CSV

The 14 end-to-end API tests need a MySQL database whose name ends in `_test` (`TEST_DATABASE_URL`). Without one they are skipped with a warning, so a run without a database shows 83 passed and 14 skipped.

## Constraints from the user

- Do not run Docker.
- Open-source speech-to-text only; no paid vendors.
- `D:\Kairos-archive\kairos (3)` (v0.2) is read-only reference.
- Commit to git only when asked. First commit made 2026-11-03 at the user's request.
- No code changes without asking first.
- Never print `.env` values; mask every secret when inspecting.
- The old `kairos` database holds older data from May 2026 (16 users). Do not migrate into it or change it without asking.
- Run tests with `TEST_DATABASE_URL` set in the shell, because `apps/api/vitest.config.ts:13` does not load `.env`.

## Waiting on the user

1. OK to copy take 1's audio (`.data/audio/u1/mvzopxtl-65e2b7e9`, WebM with no file extension) to a folder outside the repo before the API starts again, and which folder. Then OK to run the speech-to-text comparison, plus the exact words of take 1 and optionally 2 to 4 more recordings with exact words. dev:api and dev:web were stopped at session close on 2026-11-03.
2. Optional: rotate the Groq, Resend, Sentry and Turnstile keys in `.env` (printed in the 2026-10-31 session transcript; unused by v3).
3. Which retention definition is the kill gate: a rep exactly on day N, or a rep on day N or later.
4. Review of the 25 prompts and 4 rubrics in `packages/db/src/seed/course1.ts`.
5. Later: server and domain, Expo/EAS account, about 20 recordings with transcripts for the benchmark, cohort recruitment.

## Not verified, highest risk first

1. Mobile app at runtime: recording, noise metering, upload, playback, reminders.
2. Web app in a browser: replay, settings and survey (sign-up through result worked on 2026-11-03).
3. Quality of real speech-to-text and real AI grading: one rep run, neither measured.
4. Docker image and deploy files; MySQL 8.4 (tests ran on 9.7).
5. Delivery thresholds, filler list and noise limits are first guesses.

## Risks from the 2026-11-01 repo review, worst for users first

Found by reading the code, except where marked unmeasured. Nothing here has been fixed.

Added 2026-11-03 from the live run: speech-to-text failures show as "Grading is not available"; the API log keeps only the first 500 characters of Python's error, which cut off the real cause; `python` and `py` are the same interpreter here, so a failure runs twice; the audio is deleted on failure, so a failed rep cannot be retried from the server; the `Dockerfile:22` install is unpinned.

1. Only one real rep has run (2026-11-03): tests use mock speech-to-text and a mock or fake LLM, and `apps/web` and `apps/mobile` have no tests.
2. False "English only" retries (unmeasured): any Whisper language result other than `en` forces a retry (`language.ts:39-42`).
3. Delivery bands may be too generous (unmeasured): Whisper may drop fillers and stretch word timings across pauses. The deferred benchmark was the planned check.
4. Content and structure bands are not calibrated: prompts and rubrics are unreviewed, with no human-graded comparison set.
5. LLM failures cost the user a rep: any extra key, wrongly cased band or action item over 280 characters returns a 503 with no repair (`grader.ts:95-99`). The configured model is free tier. Resubmitting reruns speech-to-text too.
6. Slow grading and duplicate takes: each rep starts a new Python process and reloads the model, with no queue. The timeout is 180s per Python candidate, up to 3. Uploads have no idempotency key, so a resubmit can add a second take and 10 more XP.
7. Rate limits are per IP (`routes/index.ts:50-59`): shared Wi-Fi or carrier NAT can hit 10 auth requests or 12 takes a minute. Tests bypass the limiter.
8. Consent wording says "Recordings are private to you", but transcripts go to OpenRouter and that is not disclosed.
9. 30-day deletion gaps: a crash between saving audio and writing the take leaves an orphan file (`take.service.ts:151-158`); phone copies are not deleted; `backup.sh` covers MySQL only.
10. Kill-gate metrics can be skewed: day N counts as eligible while in progress and `today` is UTC (`metrics.ts:88`, `scripts/metrics.ts:21`); retakes count as reps; deleted accounts leave the denominator; an invite code can change a set cohort (`user.service.ts:54-57`).
11. Prompt edits do not reach a seeded database: the seed exits if Course 1 exists.
12. No password reset or change.
13. Unexpected sign-outs: a lost refresh response or two tabs refreshing at once can clear the session.
14. Rep state lives only in memory: refreshing after an upload error loses the recording on web.
15. Web noise check: measured after noise suppression; `AudioContext` is never resumed; "Check again" leaves the old mic stream open (`Rep.tsx:77`). The retry message says 15 seconds, but the code requires 10.
16. Weaker guards: open registration with no daily rep cap; no audio length limit beyond 6 MB; the placeholder `JWT_SECRET` in `.env.example` passes validation; production accepts the mocks if set explicitly.

## Next step

After the user's OK, copy take 1's audio out of the repo before any `pnpm dev:api`. Then compare the speech-to-text candidates outside the project and report. Then click through replay, settings and the survey on web, then run the mobile app on an Android phone. Code changes need the user's approval first.
