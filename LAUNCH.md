# Launching the Phase 0 pilot

Phase 0 is a 4-week retention test with about 100 people in two groups (PRD, "Phase 0"). The code
is ready; what is left needs your accounts and your phone. Steps in order:

| # | Step | Who | Time |
|---|---|---|---|
| 1 | Put the server up: `deploy/README.md` steps 1 to 7 | you, with the guide | about 1 hour |
| 2 | Build the Android app (below) | you | 30 minutes, mostly waiting |
| 3 | Dry run: 2 or 3 friends use it for 2 days; read the daily report each morning | you | 2 days |
| 4 | Send the invites (below) to groups A and B on the same day | you | |
| 5 | Every morning: the daily report. Every Monday: the metrics | you | 5 minutes |
| 6 | Week 4: the decision (below) | you | |

Optional but useful before step 4: record the speech-to-text samples described in
`D:\Kairos-stt-samples\HOW-TO-RECORD.txt` and type out take 1 in `take1.txt` there. They show
whether a bigger speech-to-text model is worth its slower speed on Indian-accented answers.

## Before inviting anyone

**No invite goes out while anything on `/terms` or `/privacy` still shows "[To decide: ...]".** Three are left:

1. Hosting company and region (`Privacy.tsx`)
2. Contact email (`Terms.tsx`, and `SUPPORT_CONTACT` in `deploy/.env`, which fills in `Privacy.tsx`)
3. Date of the terms: the day of the first invite (`Terms.tsx`)

Decided on 2026-12-25: run by Umesh Chandra Tirumani, an individual, Hyderabad; 18 and over, confirmed at sign-up;
Hyderabad courts; answers are read only to check the grader, and only for users with `graderReviewAt` set.

People delete one recording themselves: History, open the answer, Delete this recording.

**The free Nemotron must not grade real users.** NVIDIA's page for it says not to send personal data, and that what it gets is
logged and used to improve NVIDIA's products. Set `OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b` (paid; the code only uses
companies that keep nothing) once it passes `grader-check.ts`, then correct the AI part of the privacy text to match.

Set `ALERT_URL` in `deploy/.env`, so your phone gets a message when grades wait more than 90 minutes.

Both texts were written by Claude from what the code does. They are not legal advice: have someone who knows
India's data protection law read them.

## Building the Android app (APK)

Expo builds the APK in its cloud for free; you get a download link to share. You need a free
Expo account (https://expo.dev/signup).

1. In `apps/mobile/eas.json`, replace `https://SET-THE-SERVER-ADDRESS.sslip.io` with your server's
   address from `deploy/README.md` step 3. The app talks only to that address.
2. In PowerShell:

   ```powershell
   cd D:\Kairos\apps\mobile
   npx eas-cli login
   npx eas-cli init
   npx eas-cli build --platform android --profile preview
   ```

   `init` links the app to your Expo account (it adds a project id to `app.json`; commit that).
   When the build asks to generate an Android keystore, say yes: Expo keeps it for you.
3. When it finishes, the command prints a link to the APK. Install it on your own phone first and
   do one rep. People installing it must allow "Install unknown apps" for their browser; Android
   asks the first time.

People without Android use the web app at `https://<DOMAIN>` in Chrome; it works the same way.

## Groups and invite codes

Set two codes in `deploy/.env` on the server, for example `INVITE_CODES_A=pilot-a` and
`INVITE_CODES_B=pilot-b`, then restart (`docker compose ... up -d`). The code someone signs up with
decides their group, and it never changes. With codes set, nobody can sign up without one.

| Group | Size | Who | Code |
|---|---|---|---|
| A: Placement | 50 | Final-year students with placement or job interviews in the next 3 months | pilot-a |
| B: No deadline | 50 | Juniors, and freshers already working | pilot-b |

Invite everyone within the same 2 or 3 days, so the weeks line up. Add yourself and testers as
test accounts (`admin.cjs exclude <email>`) so they stay out of the numbers.

## Invite messages

Group A (WhatsApp or similar; fill in the link and address):

> Hi! I'm running a small 4-week test of Kairos, an app for getting better at speaking in
> interviews. Every day you answer one interview question out loud (90 seconds max) and get quick
> feedback on what you said, how you structured it and how you spoke. Free, about 3 minutes a day.
>
> Android: <APK link> (allow "Install unknown apps" when asked). Or open https://<DOMAIN> in Chrome.
> Invite code: **pilot-a**
> Privacy: https://<DOMAIN>/privacy
>
> Reply here if anything breaks. It would help me a lot if you stick with it for the 4 weeks.

Group B: the same message with code **pilot-b**, and "for getting better at speaking at work and
in interviews" in the first line.

Forgotten passwords: people message the contact in `SUPPORT_CONTACT`; you run
`admin.cjs reset-password <email>` and send them the new password privately.

## Every morning (5 minutes)

`k exec api node apps/api/dist/admin.cjs report` (the `k` shortcut is in `deploy/README.md`). Look for:

- **Held grades waiting** above zero for more than a day: the free AI quota is not enough. Raise it
  by buying OpenRouter credits (Known limits). Add another model only after it passes the grading test (`grader-check.ts`).
- **Given up** above zero: the AI models returned unusable answers 6 times for those reps.
  Check `k logs --since 24h api | grep -i grader`.
- **Speech-to-text failures** above zero, or **asked to retry** high for one reason: open the logs.
- **AI grader requests** close to the limits: same as held grades.

## Every Monday

`k exec api node apps/api/dist/metrics.cjs` prints the kill-gate table: PASS, FAIL or NOT YET
for each gate, with how many people each figure is based on. Retention counts a person on day N
only if they did a rep on exactly day N after sign-up, in their own time zone. Days per week counts days
with at least one finished rep, in weeks from sign-up; a finished week with no rep counts as 0.

## The week-4 decision (from the PRD)

| Gate | Pass line |
|---|---|
| D7 retention, voice reps (both groups) | 40% |
| D28 retention, Group A | 25% |
| D28 retention, Group B | 20% |
| Days per week, median per active user | 4 |
| Replay usage | 30% of active users |
| Grade trust ("the grade felt fair") | 70% agree |

Group B passes: go to Phase 1 (consumer build). Only Group A passes: Kairos is seasonal and B2B is
the realistic path. Neither passes: shelve or rethink the core rep. D7 below 40%: fix onboarding and
the first unit, and rerun once.

## Known limits

- One recording is transcribed at a time. If more than 6 are waiting, people get "Kairos is busy,
  your recording is saved, send it again in a few minutes" and the app keeps it for them. The
  default reminder is 19:00, so that hour is the busiest.
- The free OpenRouter plan covers 50 grades a day, too few for 100 people. An account that has bought 10 credits gets
  1,000 a day (then set `OPENROUTER_DAILY_LIMIT=1000`). Past the limit, reps are held and graded
  later; they still count for the streak.
- Raw audio is deleted after 30 days; transcripts and grades stay until the recording or the account is deleted.
- Kairos is for people aged 18 and over (privacy notice).
