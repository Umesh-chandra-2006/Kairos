#!/bin/sh
# One-time setup of a fresh Oracle Cloud Ubuntu server (Ampere A1, ARM) for Kairos.
# Run as the default "ubuntu" user, after cloning the code to /srv/kairos (deploy/README.md, step 4):
#   sh /srv/kairos/deploy/setup-server.sh
# It installs Docker and git from Ubuntu's own packages, opens ports 80 and 443 in the server's
# firewall (Oracle's images allow only SSH), makes the backup folder and adds the daily backup to
# cron. Safe to run again.
set -eu

sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 git iptables-persistent
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"

# Open a port before Oracle's final REJECT rule, once.
open_port() {
  proto="$1"
  port="$2"
  if sudo iptables -C INPUT -p "$proto" --dport "$port" -j ACCEPT 2>/dev/null; then
    return
  fi
  reject_line="$(sudo iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')"
  if [ -n "$reject_line" ]; then
    sudo iptables -I INPUT "$reject_line" -p "$proto" --dport "$port" -j ACCEPT
  else
    sudo iptables -A INPUT -p "$proto" --dport "$port" -j ACCEPT
  fi
}
open_port tcp 80
open_port tcp 443
open_port udp 443
sudo netfilter-persistent save

sudo mkdir -p /srv/kairos-backups
sudo chown "$USER":"$USER" /srv/kairos-backups
chmod 700 /srv/kairos-backups

# Daily database backup at 03:00 server time (UTC on Oracle images).
( crontab -l 2>/dev/null | grep -v 'deploy/backup.sh' || true
  echo "0 3 * * * cd /srv/kairos && sh deploy/backup.sh >> /srv/kairos-backups/backup.log 2>&1" ) | crontab -

echo
echo "Setup done. Log out and SSH in again (so you can run docker without sudo),"
echo "then continue with step 5 of deploy/README.md."
