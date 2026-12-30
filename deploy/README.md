# Putting Kairos on an Azure server

One server runs everything: the API with the web app, the speech-to-text model that counts ums, MySQL, and
Caddy for HTTPS. It runs on Azure for Students: $100 of credit for 12 months, no card (Oracle refused the card, 2026-12-30).
The AI grader is Gemma on Cloudflare's free plan.
AssemblyAI, which writes down the words, is paid once its free credit is used up.

You need: the Azure for Students account, an AssemblyAI key, the Cloudflare account id and token, and this laptop with the repo.
Steps 1 to 3 are in the Azure portal and at Namecheap; the rest is typed into a terminal.

## 1. Create the server

Azure portal: **Virtual machines > Create**.

- Region **Central India** (Pune), availability zone 2, security type **Standard**.
- Image **Ubuntu Server 24.04 LTS, Arm64**; size **Standard_B2ps_v2** (2 cores, 8 GB). The student account has no quota for
  the newer D sizes, and Trusted launch hides this one.
- User name `kairosuser`; **SSH public key**. The private key is `C:\Users\<you>\.ssh\kairos.pem` on the laptop.
- Inbound ports 22, 80 and 443. Disk: Standard SSD, 64 GB. Auto-shutdown off.

Note the **public IP address** shown once the instance is running.

## 2. The web ports

Step 1 opened them. To check: the server's **Networking** page lists 22, 80 and 443 as allowed.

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
git bundle create kairos.bundle main
scp -i $HOME\.ssh\kairos.pem kairos.bundle kairosuser@<IP>:~/
ssh -i $HOME\.ssh\kairos.pem kairosuser@<IP>
```

Now on the server:

```sh
sudo mkdir -p /srv/kairos && sudo chown kairosuser:kairosuser /srv/kairos
git clone -b main ~/kairos.bundle /srv/kairos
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

On the laptop: `git bundle create kairos.bundle main`, then `scp` it to the server as in step 4.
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
ls /srv/kairos-backups
bash /srv/kairos/deploy/restore.sh /srv/kairos-backups/kairos-<date>.sql.gz
```

It turns Kairos off, saves the current data as a new backup, shows what will change, and asks before it does anything. What people
deleted after that backup is deleted again. Lost: accounts and recordings made after it. Everyone has to log in again, and a
password changed after the backup is the old one again.

It reads the deletions from the current database. If that database is gone (server or disk lost), nothing knows what people
deleted after the newest backup: repeat the ones asked for by email with `admin.cjs delete-account`, before starting the app.

## Things to know

- **Credit.** Prices of 2026-12-30, Central India, 30 days: B2ps_v2 $32, disk $6, IP address $4, so about $41 and ten weeks
  of the $100. See what is left at Azure portal > Education. When the credit is used up Azure stops the server; there is
  no charge. Before that, copy the data off or close the pilot and delete it.
- **Never delete the machine** to save credit: its disk, with all data and backups, can be deleted with it. **Stop** in the
  portal keeps both and stops the cost of the machine, not of the disk and IP address.
- **Backups hold personal data** (emails, transcripts). Keep `/srv/kairos-backups` private. Copy
  one off the server now and then: `scp -i $HOME\.ssh\kairos.pem kairosuser@<IP>:/srv/kairos-backups/<file> .`
  Delete that copy before it is 16 days old: the privacy page promises it.
- **Speed.** Recordings go through this server's speech model one at a time: 16 s for a 90-second answer, 79 s for the last of
  five sent together, about 1.8 GB of memory (2026-12-30, B2ps_v2). This size saves up time to run at full speed; if it
  ever used all of it, it would drop to 40% and an answer would take 40 s. `/health` shows `sttQueue`.
- **AI quota.** Cloudflare's free plan gives 10,000 neurons a UTC day, about 116 grades; new ones from 5:30 am in India.
  When they are used up, reps still count and delivery shows at once; content and structure arrive later. The daily
  report shows how many were used.
