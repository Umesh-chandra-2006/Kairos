## Now
D:\Kairos is the only Kairos codebase (user decision, 2026-12-25). Work is on branch main, the default since 2026-12-30 (user); one-kairos was merged into main and master that day. Pushed to the public GitHub repository Umesh-chandra-2006/Kairos on 2026-12-30 (user); the older project's main is kept there as old-main.
- [ ] Docker: image builds and passes /health on kairos_test with stub speech and grading (2026-12-27); still untried: the full deploy setup (compose, MySQL container, Caddy), sign-up, a recording, the real speech worker
- [ ] Terms and privacy: hosting, contact email and date still open; no invites before they are filled in (LAUNCH.md)
- [ ] Typecheck and tests pass 2026-12-27, not yet seen running: approved wording, NVIDIA credit in both settings screens, "days per week" metric and its tests, AssemblyAI as the server default, backup clean-up first
- [ ] Privacy text: final version is in the apps, waiting for the user's yes; server city and country still open
- [ ] Tip and order wording (grader@8) written, not tried on a model yet: part of the 24 test grades
- [ ] Before the first invite: grade 3 or 4 real recordings, one with speech-to-text mistakes (user, 2026-12-30)
- [ ] Final test by the user personally, just before deployment (user, 2026-12-30): nothing is deployed before it
- [ ] Test a restore on the server before the first invite (deploy/README.md)
- [ ] Cohere test on the Azure server (user, 2026-12-30): one 90 s answer within 30 s, last of 5 within 2.5 min, at least 2 GB free; on a miss show numbers and options, change nothing. On a pass: build the user version of the app with the final address
- [ ] Word-for-word speech-to-text: built and tried on real models; all tests pass, database tests included; waits on the user's live rep with ums (planned 2026-12-26) and their ears for the um count
- [ ] Ten-transcript test (ums in and out, do bands move): needs the user's OK, uses 20 of the 50 daily OpenRouter requests
- [ ] Delivery filler limits (2 and 6 a minute) were set for Whisper, which drops ums; re-tune on real reps
Launch work, started 2026-12-20 ("fix everything, make it ready to launch"). User decisions that day: Oracle Cloud free ARM server; Android APK through EAS; free AI models only, OpenRouter free plus Groq free plan, and held grades past all caps; kill gate uses a rep on exactly day N; MySQL97 start/stop, local commits, installs, model downloads and local Docker allowed.
- [ ] L6 Deployment for the Oracle free ARM server: files written, NOT committed, image NOT yet built (local test build stopped mid-way at session end): Dockerfile (unprivileged user, pinned Python venv), apps/api/requirements-stt.txt, deploy/docker-compose.prod.yml, Caddyfile, backup.sh, setup-server.sh, update.sh, deploy/README.md, .env examples
- [ ] L8 Launch docs: LAUNCH.md and the /privacy page written, NOT committed; also uncommitted: STT busy limit (STT_MAX_QUEUE), privacy links in both apps, mobile "built without server address" message
- [ ] L7 Android APK through EAS: eas.json preview profile has EXPO_PUBLIC_API_URL placeholder; needs the user's Expo login and the server address; not yet bundled locally with expo export
- [ ] Speech-to-text comparison: small chosen for launch (3.5x faster than medium/turbo/distil on take 1; the first parakeet run was a setup fault, see progress.md 2026-12-26). WER waits on the user's take1.txt and script recordings in D:\Kairos-stt-samples
- [ ] Grade-trust survey not yet seen working in a browser (needs 3 graded reps on one account)

## Next
### Update 3.1 (user, 2026-12-30; full brief: D:\Kairos-tools\prompts\next-session-update-3.1.md)
- [ ] Notice humming and other voiced sound that is not words; take 9 on the server was hummed and got Delivery Strong
- [ ] Playback from the first answer, in the result and in History
- [ ] Short first-time tour, like Arcanis
- [ ] A name for each of the 25 reps (user sees the list first); a friendly message on a locked rep; still one new rep a day
- [ ] Skill radar: average instead of the lower middle band; clearer look
- [ ] "Update available" message in the phone app, linking to the newest release (user, 2026-12-30)
- [ ] Fifth tab, Practice: units, reps, try again, playback
- [ ] Web app in the phone app's look with the same tabs; preview first (user, 2026-12-30, replaces 'not before January 2027')

Build from scratch in D:\Kairos. "D:\Kairos-archive\kairos (3)" (v0.2) is read-only reference: copy useful pieces, never edit it.
Stack (keep v0.2 choices): pnpm 10 workspaces, Node 22, TypeScript, Express 4, zod, MySQL 8 + Drizzle, custom JWT (jose) + bcryptjs, Expo 54 mobile, Vite + React web fallback, OpenRouter via openai SDK, faster-whisper (local python) for STT, vitest.

### Phase 0 build (~2 weeks)
- [ ] (deferred by user 2026-10-11) STT benchmark script (scripts/stt-benchmark/): runs faster-whisper small / medium / large-v3-turbo, distil-large-v3 over every audio file in a folder that has a matching .txt reference; outputs CSV of WER, filler recall, word-timestamp sanity, CPU seconds per clip. Start from v0.2 apps/api/scripts/transcribe.py; fix confidence (use w.probability directly, not 1 + probability).
- [ ] (deferred by user 2026-10-11) Run benchmark; pick model; record choice in progress.md
- [ ] Onboarding screens (web + mobile): API tested; screens typecheck and build but have not been clicked through in a browser or on a phone
- [ ] Mobile app on a real phone: all screens written (auth, onboarding, path, recorder with prep/noise check/timer/90s cap, result, replay, settings); typecheck clean and Android JS bundle exports; never run on a device
- [ ] Daily reminder on a real phone: local notifications scheduled 7 days ahead in the mobile app (no push server); scheduling logic unit tested; never seen firing on a device
- [x] Replay playback on a real phone: both recordings play (user, 2026-12-30)
- [ ] Deployment: Dockerfile, deploy/docker-compose.prod.yml, Caddyfile, backup.sh, deploy/README.md written; never built or run (user said do not run Docker; needs host + domain)
- [ ] Mobile release: eas.json has an APK profile; needs user Expo/EAS account to build
- [ ] End-to-end test on a budget Android device; measure per-rep cost and latency
- [ ] Pilot: 5 to 10 users for 3 days; fix blockers before cohort launch

### Phase 0 run (4 weeks)
- [ ] Recruit ~100 users: 50 Group A (final-year, placement season), 50 Group B (juniors + working freshers); invite codes per group
- [ ] Launch cohort; monitor errors, STT failures, retry rate, grading latency daily
- [ ] Week 1 check: D7 retention vs 40% pass line; if missed, fix onboarding and first unit, rerun once
- [ ] Week 4: compute all kill-gate metrics (D7 >= 40%, D28 A >= 25%, D28 B >= 20%, days per week, median >= 4, replay >= 30%, grade trust >= 70%)
- [ ] Week-4 decision, logged in progress.md: B passes -> Phase 1 consumer build; only A passes -> B2B path; neither -> shelve or rethink the core rep

## Later (gated: start only after the gate before it passes)
### Phase 1 (only if Group B passes Phase 0)
- [ ] LLM-generated prompts inside human-written unit templates
- [ ] Multi-judge grading agreement, human-graded calibration set, blind re-scoring
- [ ] Weekly leagues
- [ ] Course 2: Explain Your Code (walk through a function, defend a design choice, debug out loud)
- [ ] Skill map (delivery, structure, content) updated after every rep
- [ ] Full take history with grade and action item
- [ ] Unit completion badges
- [ ] Payments: Free (1 graded rep/day, Course 1) vs Kairos Plus (Rs 99-149/month or Rs 699-999/year); free-tier rep cap from measured per-rep cost
- [ ] Verify competitors (AI spoken-English apps, Duolingo) before Phase 1 build
### Phase 2
- [ ] Friends and college groups
- [ ] Course 3: Speaking at Work; Course 4: Presentations and Group Discussions
- [ ] Teams tier (college/company groups with progress dashboard), priced after consumer traction
### Later
- [ ] Course 5: Confident English (regional-language speakers)
- [ ] Higher-paying English-learning markets

## Blocked
- [ ] STT benchmark real run: needs ~20+ Indian-English recordings from budget Android phones, each with an exact reference transcript (.txt), from the user
- [ ] Oracle Cloud server: the user creates the account and the free ARM instance; the deploy files can be finished first
- [ ] Mobile release: needs the user's Expo login (`npx eas-cli login`) and the server address for the build
- [ ] Cohort recruitment: user-run (college, batch groups, working freshers)

## Done
- [x] Deploy guide: Oracle limits (2 cores, 12 GB), idle rule, own web address, Cloudflare grader (2026-12-30)
- [x] Gemma is the main grader; grades arrive in the background, one request per rep; tokens, neurons and time saved per grade (2026-12-30)
- [x] Recordings wait when speech-to-text fails, deletions at AssemblyAI confirmed and retried, alerts split into expected and failing (2026-12-30)
- [x] Cloudflare Workers AI as a grading provider (off until a model passes); OpenRouter refused in production (2026-12-30)
- [x] Message to the operator when grades wait over 90 minutes (ALERT_URL): built and tested; needs an address on the server (2026-12-30)
- [x] New rubrics on the pilot's first AI model: 16 of 16 grades as expected (2026-12-30)
- [x] Review of the 25 prompts and 4 rubrics, applied (2026-12-30)
- [x] Delete-one-recording button, seen working on the phone and in the web app (2026-12-30)
- [x] Tips never show gaps like "[your year]" (2026-12-30)
- [x] Phone check on test app v5: offline opening, Hindi word, held grade, "pauses not measured", delete button, NVIDIA credit (2026-12-30)
- [x] Phone test: all five checks pass on the vivo V2047 (2026-12-26)
- [x] AssemblyAI for the words plus the local model for ums and pauses, seen in real reps on the phone (2026-12-26)
- [x] Phone app in one typeface, Inter (user's choice), seen on the phone (2026-12-26)
- [x] Group B fixes 4, 5, 8, 6, 7 and the phone-test findings (not sent yet, filler names, two-part tips, app_open counted several times, OpenRouter 404), one commit and test each (2026-12-26)
- [x] Transcript of the user's own answer after a rep and from History, phone and web (user's request) (2026-12-26)
- [x] Phone app: design A, sign-in screen and tabs, seen on the phone (2026-12-26)
- [x] L3 Speech-to-text worker: one long-lived faster-whisper process, model loaded once, queue with timeout and restart, 95 s trim, English transcription with non-English flagged only at detector certainty >= 0.8; take 1 runs in 18 s after a 5 s one-time load (2026-12-20)
- [x] L4 Clients (web and mobile): invite code at sign-up, held-grade screens and Feedback-ready card, change password and forgot-password help, privacy text, Idempotency-Key uploads, unsent recordings kept, noise-check fixes, mobile cache cleanup; web checked end to end in headless Chrome with a fake microphone (2026-12-20)
- [x] L5 Admin and ops scripts: admin.cjs report/users/reset-password/exclude/include/invite-codes, metrics.cjs kill-gate table, bundled in the build (2026-12-20)
- [x] L2 Migration 0001 and backend: resend-safe uploads (Idempotency-Key), held grades with a background job, free-model chain OpenRouter then Groq with daily limits in llm_usage, refresh-token 60 s grace, deleted-account records for metrics, metrics exclusion flag, password change, invite-only sign-up, daily recording cap, orphan audio sweep, GET /api/config; 131 tests pass (2026-12-20)
- [x] L1 Backend fixes: lenient grader parsing, cohort fixed once set, kill-gate metrics on exact day N with per-user local days and a pass/fail table, production env guards, quality-gate message, seed updates edited prompts in place, per-user rate limits, tests read TEST_DATABASE_URL from .env, stale duplicate line removed from .env (2026-12-20)
- [x] Kill-gate retention definition: a rep on exactly day N (user decision, 2026-12-20)
- [x] Copied take 1's audio to D:\Kairos-stt-samples\take1.webm, checksum verified, user approved (2026-12-20)
- [x] First live run: one real web rep graded and saved; asrModel faster-whisper:small, llmModel openrouter:nvidia/nemotron-3-ultra-550b-a55b:free; 74s to grade; accuracy not yet checked (2026-11-03)
- [x] First git commit of D:\Kairos, user approved; commit further only when asked (2026-11-03)
- [x] Dropped the 7 empty leftover tables from the old kairos database, user approved; its older data is unchanged (2026-11-03)
- [x] Moved "kairos (3)" and Kairos-phase1 to D:\Kairos-archive, user approved (2026-11-03)
- [x] Fixed speech-to-text crash: av 15.1.0 installed, user approved (2026-11-03)
- [x] Local dev database: kairos_v3 on MySQL97 (port 3306), migrated and seeded; kairos_test for tests (2026-11-01)
- [x] Full test run with a database: 97 of 97, mocks only (2026-11-01)
- [x] Read-only repo review; ranked risks in status.md (2026-11-01)
- [x] faster-whisper 1.2.1 installed (pip, user OK) (2026-10-31)
- [x] OPENROUTER_API_KEY present in .env (2026-10-31)
- [x] Inspect repo, create progress.md and tasks.md (2026-10-10)
- [x] Inspect v0.2 codebase, record real stack (2026-10-10)
- [x] Scaffold monorepo: git init, root config, packages/config, apps/api GET /health, docker-compose, .env.example; pnpm -r test passes (2026-10-10)
- [x] packages/db: schema, migration, client (2026-10-11)
- [x] Auth: register/login/refresh/logout (JWT + bcrypt), tested (2026-10-11)
- [x] Seed Course 1, units 1 to 4, 25 hand-written prompts with tip + rubric (2026-10-11)
- [x] Delivery stats: wpm, fillers, pauses over 2s, bands, unit tests (2026-10-11)
- [x] Language check flags non-English (2026-10-11)
- [x] Quality gate: retry (no grade) on silent, too short, noisy, non-English, no timestamps (2026-10-11)
- [x] Recording upload endpoint (raw body, 6 MB cap, 90s cap) + audio storage (2026-10-11)
- [x] Raw audio deletion job (30 days, keeps transcript and stats) (2026-10-11)
- [x] Grade merge: 3 bands + one action item; persist Take (2026-10-11)
- [x] Streak (1 freeze per week), flat 10 XP per rep, longest streak (2026-10-11)
- [x] Event logging: app open, record, grade, retry, replay, survey answer (2026-10-11)
- [x] Grade-trust survey (API + both clients; asked after 3rd rep, then weekly) (2026-10-11)
- [x] Account deletion API (audio, takes, events, progress, tokens) (2026-10-11)
- [x] Metrics script: pnpm metrics (retention per group, reps/week, replay, trust, latency, cost) (2026-10-11)
