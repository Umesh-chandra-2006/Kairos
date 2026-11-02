# Kairos v3 status

Last updated: 2026-11-03 01:05. This file is a snapshot of where the project stands. History is in `progress.md`; the task list is in `tasks.md`.

## Where things stand

Phase 0 build is written. The backend is tested end to end with mocks. No real rep has completed: the first attempt (2026-11-03) failed at speech-to-text. The web app has now been used in a browser as far as uploading a recording. The mobile app has never been run. The speech-to-text benchmark is deferred by the user.

**Current blocker:** the second real rep (2026-11-03) passed speech-to-text and the quality gate, then OpenRouter returned 404 because the configured free model is no longer free. No take was saved. The user must pick a model for `OPENROUTER_MODEL` in `.env`. The real LLM has still never returned a grade.

**Fixed:** PyAV 19.0.2 removed the `metadata_errors` argument that faster-whisper 1.2.1 passes to `av.open`, which crashed every transcription. av 15.1.0 is now in the global Python. The `Dockerfile:22` install is unpinned and would likely hit the same crash.

**One Kairos:** the app is `D:\Kairos`, its database is `kairos_v3`, and its PRD is `docs/Kairos v3 PRD Speak Well, Daily.md`. Old folders moved to `D:\Kairos-archive` on 2026-11-03.

| Part | State |
| --- | --- |
| Database (`packages/db`) | Done and tested: schema, one migration, Course 1 seed (4 units, 25 prompts). Dev database is `kairos_v3` on MySQL97 (port 3306), migrated and seeded, with no users or takes yet. Tests use `kairos_test` |
| API (`apps/api`) | Done and tested: auth, onboarding, path, take upload and grading, replay, events, survey, account deletion, 30-day audio deletion, metrics script |
| Shared client (`packages/shared`) | Done and tested |
| Web fallback (`apps/web`) | Written; typecheck and production build pass. 2026-11-03: user registered, onboarded and uploaded a 156 KB recording in a browser. Result, replay and settings screens not yet seen working |
| Mobile app (`apps/mobile`) | Written; typecheck passes and the Android bundle exports; never run on a phone |
| Real speech-to-text | Works on one real rep (2026-11-03): passed the quality gate about 25s after upload. The transcript was not saved, so accuracy is unchecked |
| Real AI grader | Code written; reached OpenRouter once and got a 404 (model no longer free); has never returned a grade |
| Deployment (`Dockerfile`, `deploy/`) | Written; never built or run |
| Speech-to-text benchmark | Deferred by the user; CrisperWhisper dropped for now |

Phase 1 was started on 2026-10-11 in a separate copy, now at `D:\Kairos-archive\Kairos-phase1`, which has its own status file and no git commits.

## Checks at last run

- `pnpm -r typecheck`: clean in all 6 packages
- `pnpm -r test` (2026-11-01, `kairos_test` on MySQL 9.7, `TEST_DATABASE_URL` set in the shell): 97 of 97. These still use mock speech-to-text and a mock LLM
- `pnpm build`: web build and API bundle pass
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

1. Which OpenRouter model to use, then one more spoken rep at http://localhost:5173. dev:api and dev:web were left running on 2026-11-03.
2. Optional: rotate the Groq, Resend, Sentry and Turnstile keys in `.env` (printed in the 2026-10-31 session transcript; unused by v3).
3. Which retention definition is the kill gate: a rep exactly on day N, or a rep on day N or later.
4. Review of the 25 prompts and 4 rubrics in `packages/db/src/seed/course1.ts`.
5. Later: server and domain, Expo/EAS account, about 20 recordings with transcripts for the benchmark, cohort recruitment.

## Not verified, highest risk first

1. Mobile app at runtime: recording, noise metering, upload, playback, reminders.
2. Web app in a browser: result, replay and settings screens (sign-up, onboarding and upload worked on 2026-11-03).
3. Real speech-to-text on real speech and real AI grading.
4. Docker image and deploy files; MySQL 8.4 (tests ran on 9.7).
5. Delivery thresholds, filler list and noise limits are first guesses.

## Risks from the 2026-11-01 repo review, worst for users first

Found by reading the code, except where marked unmeasured. Nothing here has been fixed.

Added 2026-11-03 from the live run: speech-to-text failures show as "Grading is not available"; the API log keeps only the first 500 characters of Python's error, which cut off the real cause; `python` and `py` are the same interpreter here, so a failure runs twice; the audio is deleted on failure, so a failed rep cannot be retried from the server; the `Dockerfile:22` install is unpinned.

1. The real rep has never run: tests use mock speech-to-text and a mock or fake LLM, and `apps/web` and `apps/mobile` have no tests.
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

After the user picks a model, set `OPENROUTER_MODEL` in `.env` and restart dev:api. The user records one more rep in the browser, then check `asrModel` and `llmModel` on the saved take and read the API log. The model is already downloaded. Code changes need the user's approval first. Then run the mobile app on an Android phone.
