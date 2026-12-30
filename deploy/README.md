# Putting Kairos on an Oracle Cloud server

One server runs everything: the API with the web app, the speech-to-text model that counts ums, MySQL, and
Caddy for HTTPS. It is meant for Oracle Cloud's free allowance: an Ampere A1 machine with 2 cores and 12 GB of memory
(Oracle halved it in 2026; checked on Oracle's page on 2026-12-30). The AI grader is Gemma on Cloudflare's free plan.
AssemblyAI, which writes down the words, is paid once its free credit is used up.

You need: the Oracle account, an AssemblyAI key, the Cloudflare account id and token, and this laptop with the repo.
Steps 1 to 3 are in the Oracle web console; the rest is typed into a terminal.

## 1. Create the server

The free machine exists only in the account's **home region**, chosen at sign-up: pick Mumbai or Hyderabad there.

Oracle console, home region: **Compute > Instances > Create instance**.

- Image: **Canonical Ubuntu 24.04** (the aarch64 build is picked automatically for Ampere).
- Shape: **Ampere > VM.Standard.A1.Flex**, **2 OCPUs, 12 GB memory**, no more: that is the whole free allowance
  (1,500 OCPU hours and 9,000 GB hours a month). If Oracle says "Out of capacity", try again later or another
  availability domain.
- Boot volume: leave the default (about 50 GB; 200 GB in total is free).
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

Use a name you control, not one with the server's IP in it: the phone app keeps this address for good, so if the
server ever moves you change the name's record and nobody needs a new app.

- **Your own domain:** at the company that runs its DNS, add one record: type `A`, name `kairos`, value the server's
  public IP, TTL 300 or automatic. No `AAAA` record. On Cloudflare DNS, choose "DNS only", not "Proxied".
- **DuckDNS (free):** sign in at duckdns.org, add a name, type the server's public IP in its "current ip" box, press
  "update ip". That is the A record.

Check from the laptop before step 6: `nslookup <DOMAIN>` must show the server's IP. Caddy gets the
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
(`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`), the invite codes (`INVITE_CODES_A`, `INVITE_CODES_B`, for example `pilot-a` and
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

- **Staying free.** 2 OCPUs and 12 GB across all A1 machines, 200 GB of volumes, 5 volume backups and 10 TB of outgoing
  data a month are free. With more A1 than that when the 30-day trial ends, Oracle disables all A1 machines and deletes
  them after 30 days unless the account is upgraded. After an upgrade to Pay As You Go the same allowance stays free, but
  anything above it is charged: set a budget alert (it warns, it does not stop spending).
- **Idle servers.** Oracle may take back a free machine that for 7 days stays under 20% on all three: CPU (95th percentile),
  network, and memory (2.4 GB of 12). One of them above 20% is enough, so check memory with `free -m`. Oracle's page does
  not say that Pay As You Go accounts are exempt. A server taken back is gone with its backups: keep a copy on the laptop.
- **Backups hold personal data** (emails, transcripts). Keep `/srv/kairos-backups` private. Copy
  one off the server now and then: `scp -i $HOME\.ssh\kairos.key ubuntu@<IP>:/srv/kairos-backups/<file> .`
  Delete that copy before it is 16 days old: the privacy page promises it.
- **Speed.** Recordings go through this server's speech-to-text model one at a time. On the laptop a
  54-second answer took 11 to 13 s; it has not been timed on a server. `/health` shows `sttQueue`; if it stays above 3, reps wait.
- **AI quota.** Cloudflare's free plan gives 10,000 neurons a UTC day, about 116 grades; new ones from 5:30 am in India.
  When they are used up, reps still count and delivery shows at once; content and structure arrive later. The daily
  report shows how many were used.
