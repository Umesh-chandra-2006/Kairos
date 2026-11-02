# Deploying Phase 0

Status: these files are written but have not been built or run yet. Treat the first deploy as a test.

One server runs everything: the API (which also serves the web app and runs faster-whisper), MySQL 8.4 and Caddy for HTTPS.

## What you need

- A Linux VPS with Docker. faster-whisper `small` on CPU needs about 2 GB of free RAM; 2 vCPU / 4 GB is a sensible minimum.
- A domain with an A record pointing at the server. Ports 80 and 443 open.
- An OpenRouter API key.

## Steps

1. Copy the repo to the server, for example to `/srv/kairos`.
2. `cp deploy/.env.example deploy/.env` and fill in every value. This file stays on the server only.
3. `docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build`
4. Check `https://<your domain>/health` returns `{"ok":true}`.

The API applies database migrations and seeds Course 1 by itself on start. The first graded rep downloads the
Whisper model (about 500 MB for `small`), so do one test rep before inviting users.

## Backups

Add `deploy/backup.sh` to cron (see the comment at the top of the script). It keeps 14 days of MySQL dumps.
Audio is not backed up: it is deleted after 30 days anyway.

## Mobile release (Android APK)

1. Create an Expo account and run `npx eas-cli login`, then `npx eas-cli init` inside `apps/mobile`.
2. Set the API address for the build: `EXPO_PUBLIC_API_URL=https://<your domain>` (in `eas.json` under `build.preview.env`, or as an EAS environment variable).
3. `npx eas-cli build --platform android --profile preview` produces an APK for direct install.

Daily reminders are local notifications scheduled on the phone, so no push server or push credentials are needed.

## Cohort invite codes

Set `INVITE_CODES_A` and `INVITE_CODES_B` (comma-separated) in `deploy/.env`. A user who enters a code is placed in
that group. Users without a code answer one question at onboarding instead.
