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

**No invite goes out while anything on `/terms` or `/privacy` still shows "[To decide: ...]".** One is left:
the date of the terms, the day of the first invite (`Terms.tsx`). `Privacy.tsx` names Microsoft Azure in Pune: change it if the
server ever moves to another company or city.

Decided on 2026-12-25: run by Umesh Chandra Tirumani, an individual, Hyderabad; 18 and over, confirmed at sign-up;
Hyderabad courts; answers are read only to check the grader, and only for users with `graderReviewAt` set.

People delete one recording themselves: History, open the answer, Delete this recording.

**The pilot uses only free models, and never the free Nemotron**, which logs what it gets. The server refuses to start
in production with an OpenRouter key. The grader is Gemma on Cloudflare with thinking on (24 of 24 in
`grader-check.ts`, twice). It takes 1 to 2 minutes, so grades arrive in the background. About 116 fit in a free day.

Set `ALERT_URL` in `deploy/.env`, so your phone gets a message when grades or recordings wait more than 90 minutes, when the day's
free grading allowance is used up, and when AssemblyAI has not confirmed a deletion after 24 hours.

Both texts were written by Claude from what the code does. They are not legal advice: have someone who knows
India's data protection law read them.

## Building the Android app (APK)

Built on this PC and shared as a file (user, 2026-12-30); no Expo account. With 2.5 GB of memory free and no Kairos server
running here: `sh D:/Kairos-tools/build-test-apk.sh https://kairos.subspace.codes`. The app talks only to that address.

**Keep `D:\Kairos-tools\signing` safe and copy it somewhere private.** Android accepts an update only if it is signed with
that same key; without it everyone has to uninstall and install again. Never send it to anyone or commit it.

It runs on 64-bit Android phones (almost all from the last years). People installing it must allow "Install unknown apps" for
the app they open the file with; Android asks the first time.

### Sharing it

https://github.com/Umesh-chandra-2006/Kairos/releases/latest/download/Kairos.apk always downloads the newest release (3.0.0 since 2026-12-30). Android still asks the person to tap Install. Anyone can
download it; signing up needs an invite code. For a new version, after the user's yes, copy the APK to a file named exactly
`Kairos.apk` (the link depends on the name), then:

```sh
gh release create v3.1.0 Kairos.apk -R Umesh-chandra-2006/Kairos --target <commit it was built from> --title "Kairos 3.1.0" --notes "What changed" --latest
```

Raise `versionCode` for every new version and sign with the same key, or it will not install over the old one.

Last step, only after the link above downloads the new file: set `LATEST_APP_VERSION=3.1.1` and
`LATEST_APP_SHA256=<sha256sum of that Kairos.apk>` in `deploy/.env` on the server and restart. Always change both together. Phones with an
older version (3.1.0 or later; 3.0.0 has no such message) then show "Update available" on Today; from 3.1.1 on, the app downloads the file, checks it against the fingerprint and opens Android's install window.

People without Android use the web app at `https://kairos.subspace.codes` in Chrome; it works the same way.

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
> Android: https://github.com/Umesh-chandra-2006/Kairos/releases/latest/download/Kairos.apk , then tap the downloaded file (allow "Install unknown apps" when asked). Or open https://kairos.subspace.codes in Chrome.
> For ages 18 and over. Invite code: **pilot-a**
> Privacy: https://kairos.subspace.codes/privacy
>
> Reply here if anything breaks. It would help me a lot if you stick with it for the 4 weeks.

The real codes are only in `deploy/.env` on the server; `pilot-a` and `pilot-b` stand for them here, because this
repository is public.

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

- One recording is transcribed at a time on the server. When speech-to-text fails or is too busy, the rep counts, the
  recording is kept, and the text and feedback come later. The default reminder is 19:00, so that hour is the busiest.
- Cloudflare gives 10,000 free neurons a day. When they are used up, reps are held and graded after 5:30 am in India; they
  still count for the streak.
- Raw audio is deleted after 30 days; transcripts and grades stay until the recording or the account is deleted.
- Kairos is for people aged 18 and over (privacy notice).
