## Now
- [ ] First live run: kairos_v3 migrated and seeded; tests 97 of 97 against kairos_test; dev:api and dev:web both started once and responded, then were stopped at session close (2026-11-01). 2026-11-03: both restarted and responding; user's first real rep failed with "Grading is not available" and saved no take. Cause: PyAV 19.0.2 removed the metadata_errors argument that faster-whisper 1.2.1 passes. av 15.1.0 decodes in a throwaway venv. User approved; av 15.1.0 installed globally. Second real rep got through speech-to-text and the quality gate, then failed at the LLM: OpenRouter returned 404 because the configured free model is no longer free. No take saved. Still to do: user picks a model, set OPENROUTER_MODEL in .env, user records again, then confirm asrModel and llmModel on the saved take

## Next
Build from scratch in D:\Kairos. "D:\Kairos-archive\kairos (3)" (v0.2) is read-only reference: copy useful pieces, never edit it.
Stack (keep v0.2 choices): pnpm 10 workspaces, Node 22, TypeScript, Express 4, zod, MySQL 8 + Drizzle, custom JWT (jose) + bcryptjs, Expo 54 mobile, Vite + React web fallback, OpenRouter via openai SDK, faster-whisper (local python) for STT, vitest.

### Phase 0 build (~2 weeks)
- [ ] (deferred by user 2026-10-11) STT benchmark script (scripts/stt-benchmark/): runs faster-whisper small / medium / large-v3-turbo, distil-large-v3 over every audio file in a folder that has a matching .txt reference; outputs CSV of WER, filler recall, word-timestamp sanity, CPU seconds per clip. Start from v0.2 apps/api/scripts/transcribe.py; fix confidence (use w.probability directly, not 1 + probability).
- [ ] (deferred by user 2026-10-11) Run benchmark; pick model; record choice in progress.md
- [ ] Onboarding screens (web + mobile): API tested; screens typecheck and build but have not been clicked through in a browser or on a phone
- [ ] Local faster-whisper provider: interface + mock done and tested; real provider written but never run (needs pip install faster-whisper)
- [ ] LLM grader live run: grader + strict JSON validation done and tested with mock/fake LLM; never run against OpenRouter (needs OPENROUTER_API_KEY)
- [ ] Mobile app on a real phone: all screens written (auth, onboarding, path, recorder with prep/noise check/timer/90s cap, result, replay, settings); typecheck clean and Android JS bundle exports; never run on a device
- [ ] Web fallback app in a browser: all screens written; typecheck and production build pass; server serves it; never clicked through (browser tool was unavailable), microphone flow untested
- [ ] Daily reminder on a real phone: local notifications scheduled 7 days ahead in the mobile app (no push server); scheduling logic unit tested; never seen firing on a device
- [ ] Replay playback on a real phone/browser: API tested; players written, untested
- [ ] Deployment: Dockerfile, deploy/docker-compose.prod.yml, Caddyfile, backup.sh, deploy/README.md written; never built or run (user said do not run Docker; needs host + domain)
- [ ] Mobile release: eas.json has an APK profile; needs user Expo/EAS account to build
- [ ] End-to-end test on a budget Android device; measure per-rep cost and latency
- [ ] Pilot: 5 to 10 users for 3 days; fix blockers before cohort launch

### Phase 0 run (4 weeks)
- [ ] Recruit ~100 users: 50 Group A (final-year, placement season), 50 Group B (juniors + working freshers); invite codes per group
- [ ] Launch cohort; monitor errors, STT failures, retry rate, grading latency daily
- [ ] Week 1 check: D7 retention vs 40% pass line; if missed, fix onboarding and first unit, rerun once
- [ ] Week 4: compute all kill-gate metrics (D7 >= 40%, D28 A >= 25%, D28 B >= 20%, median reps/week >= 4, replay >= 30%, grade trust >= 70%)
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
- [ ] Review of the 25 prompts and 4 rubrics (packages/db/src/seed/course1.ts): written by Claude, needs the user to read and correct
- [ ] Kill-gate retention definition: metrics report both "rep exactly on day N" and "rep on day N or later"; user must pick one before launch
- [ ] STT benchmark real run: needs ~20+ Indian-English recordings from budget Android phones, each with an exact reference transcript (.txt), from the user
- [ ] Deployment: Dockerfile, deploy/docker-compose.prod.yml, Caddyfile, backup.sh, deploy/README.md written; never built or run (user said do not run Docker; needs host + domain)
- [ ] Mobile release + push: needs user's Expo/EAS account and project ID
- [ ] Cohort recruitment: user-run (college, batch groups, working freshers)

## Done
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
