# Putting Kairos on an Oracle Cloud server

One server runs everything: the API with the web app, the speech-to-text model that counts ums, MySQL, and
Caddy for HTTPS. It fits Oracle Cloud's Always Free tier: an Ampere A1 machine with 4 cores and
24 GB of memory. The AI grader uses free OpenRouter and Groq models. AssemblyAI, which writes down the words, is paid once its
free credit is used up.

You need: the Oracle account, an AssemblyAI key, an OpenRouter key and/or a Groq key, and this laptop with the repo.
Steps 1 to 3 are in the Oracle web console; the rest is typed into a terminal.

## 1. Create the server

Oracle console, region Mumbai or Hyderabad: **Compute > Instances > Create instance**.

- Image: **Canonical Ubuntu 24.04** (the aarch64 build is picked automatically for Ampere).
- Shape: **Ampere > VM.Standard.A1.Flex**, 4 OCPUs, 24 GB memory. If Oracle says "Out of
  capacity", try again later or another availability domain; 2 OCPUs and 12 GB also work, with
  slower speech-to-text.
- Networking: keep the new VCN and public subnet; **Assign a public IPv4 address**: yes.
- SSH keys: **Generate a key pair for me**, and save the private key (for example to
  `C:\Users\<you>\.ssh\kairos.key`).

Note the **public IP address** shown once the instance is running.

## 2. Open the web ports in Oracle's network

**Networking > Virtual cloud networks >** your VCN **> Security Lists > Default Security List >
Add Ingress Rules**, three rules, each with source CIDR `0.0.0.0/0`:

| Protocol | Destination port |
|---|---|
| TCP | 80 |
| TCP | 443 |
| UDP | 443 |

## 3. Pick the web address

With no domain of your own, use the free sslip.io name for the IP: replace the dots with dashes
and add `.sslip.io`. IP `140.238.12.34` becomes **`140-238-12-34.sslip.io`**. Caddy gets the
HTTPS certificate for it by itself. HTTPS is not optional: browsers only allow the microphone
on secure pages, and Android blocks plain-HTTP requests from the app.

## 4. Copy the code to the server and set it up

On the laptop, in PowerShell, from `D:\Kairos`:

```powershell
git bundle create kairos.bundle master
scp -i $HOME\.ssh\kairos.key kairos.bundle ubuntu@<IP>:~/
ssh -i $HOME\.ssh\kairos.key ubuntu@<IP>
```

Now on the server:

```sh
sudo mkdir -p /srv/kairos && sudo chown ubuntu:ubuntu /srv/kairos
git clone -b master ~/kairos.bundle /srv/kairos
sh /srv/kairos/deploy/setup-server.sh
exit
```

The setup installs Docker, opens ports 80 and 443 in the server's own firewall, and schedules a
daily database backup. SSH in again after it (`exit`, then the same `ssh` command).

## 5. Fill in the settings

```sh
cd /srv/kairos
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
openssl rand -hex 24   # run 2 times: MYSQL_ROOT_PASSWORD and MYSQL_PASSWORD
openssl rand -hex 48   # JWT_SECRET
nano deploy/.env
```

Fill in `DOMAIN` (step 3), the two database passwords, `JWT_SECRET`, `ASSEMBLYAI_API_KEY`, the AI grader
(`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_MODELS`, and/or `GROQ_API_KEY` and `GROQ_MODELS`), the invite codes (`INVITE_CODES_A`, `INVITE_CODES_B`, for example `pilot-a` and
`pilot-b`) and `SUPPORT_CONTACT`. Save with Ctrl+O, Enter, Ctrl+X. The file never leaves the server.

## 6. Start it

```sh
cd /srv/kairos
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

The first build takes 10 to 20 minutes. Then watch the API start:

```sh
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env logs -f api
```

Wait for `Kairos API listening` and then `Speech-to-text worker ready` (the first start
downloads the speech-to-text models, about 1.2 GB). Ctrl+C stops watching; the server keeps
running. Check from the laptop: open `https://<DOMAIN>/health`; it should show `{"ok":true,...}`.

## 7. Try it before inviting anyone

On a phone, open `https://<DOMAIN>`, sign up with an invite code, finish onboarding and do one
rep. Then on the server, mark that account as a test account so it stays out of the numbers:

```sh
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec api node apps/api/dist/admin.cjs exclude <your email>
```

## Daily use

Shortcut for the commands below: `alias k='docker compose -f /srv/kairos/deploy/docker-compose.prod.yml --env-file /srv/kairos/deploy/.env'`
(add it to `~/.bashrc` to keep it).

| What | Command |
|---|---|
| Last 24 hours: users, reps, held grades, AI quota, errors | `k exec api node apps/api/dist/admin.cjs report` |
| Every account | `k exec api node apps/api/dist/admin.cjs users` |
| Forgotten password (prints a new one to send privately) | `k exec api node apps/api/dist/admin.cjs reset-password <email>` |
| Deletion request by email (shows the account; add `--yes` to delete) | `k exec api node apps/api/dist/admin.cjs delete-account <email>` |
| Leave a test account out of the metrics | `k exec api node apps/api/dist/admin.cjs exclude <email>` |
| Invite codes and group sizes | `k exec api node apps/api/dist/admin.cjs invite-codes` |
| Kill-gate metrics | `k exec api node apps/api/dist/metrics.cjs` (add `--csv` for a spreadsheet) |
| Is it up? | `k ps` and `curl -s https://<DOMAIN>/health` |
| Recent errors | `k logs --since 24h api \| grep -i error` |

Raw audio is deleted after 30 days by the API itself. The database backup runs every night at
03:00 UTC into `/srv/kairos-backups` (14 days kept; log in `backup.log` there).

## Updating

On the laptop: `git bundle create kairos.bundle master`, then `scp` it to the server as in step 4.
On the server: `sh /srv/kairos/deploy/update.sh ~/kairos.bundle`. It backs up the database first,
rebuilds and restarts. Database changes are applied when the API starts.

## Testing a restore

Do this once before inviting anyone, then monthly. It loads the newest backup into a throwaway
database next to the real one and never touches the real one:

```sh
cd /srv/kairos
alias k='docker compose -f /srv/kairos/deploy/docker-compose.prod.yml --env-file /srv/kairos/deploy/.env'
F=$(ls -t /srv/kairos-backups/kairos-*.sql.gz | head -1); echo "$F"
k exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "CREATE DATABASE kairos_restore_test"'
gunzip -c "$F" | k exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" kairos_restore_test'
k exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "SELECT (SELECT COUNT(*) FROM kairos_restore_test.users) AS users_backup, (SELECT COUNT(*) FROM kairos.users) AS users_now, (SELECT COUNT(*) FROM kairos_restore_test.takes) AS takes_backup, (SELECT COUNT(*) FROM kairos.takes) AS takes_now"'
k exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "DROP DATABASE kairos_restore_test"'
```

It worked if no step shows an error (a password warning is normal) and the backup's counts are the
same as now, or a little lower. Always run the last line: the throwaway copy holds personal data.

## Restoring a backup

```sh
cd /srv/kairos
gunzip -c /srv/kairos-backups/kairos-<date>.sql.gz | docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec -T mysql sh -c 'mysql -ukairos -p"$MYSQL_PASSWORD" kairos'
```

This replaces the current data with the backup's. Accounts and the text of recordings that people deleted
since that backup come back, so delete them again. Make a fresh backup first (`sh deploy/backup.sh`).

## Things to know

- **Idle servers.** Oracle's Always Free rules allow it to reclaim an instance that stays idle
  (very low CPU, network and memory use) for 7 days. A small pilot can look idle. Upgrading the
  account to Pay As You Go removes that rule and keeps Always Free resources free; check
  Oracle's current Always Free page before deciding.
- **Backups hold personal data** (emails, transcripts). Keep `/srv/kairos-backups` private. Copy
  one off the server now and then: `scp -i $HOME\.ssh\kairos.key ubuntu@<IP>:/srv/kairos-backups/<file> .`
  Delete that copy before it is 16 days old: the privacy page promises it.
- **Speed.** Recordings go through this server's speech-to-text model one at a time. On the laptop a
  54-second answer took 11 to 13 s; it has not been timed on a server. `/health` shows `sttQueue`; if it stays above 3, reps wait.
- **AI quota.** Without bought credits OpenRouter allows 50 grading requests a day in total.
  Groq is off (`GROQ_MODELS` empty): its model failed the grading test. When the 50 are used up, reps are held: they still count, delivery shows at
  once, and content and structure arrive later. The daily report shows the quota used.
