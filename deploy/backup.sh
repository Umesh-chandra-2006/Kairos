#!/bin/sh
# Daily MySQL backup. Keeps 14 days. Run from the repo root on the server, e.g. from cron:
#   0 3 * * * cd /srv/kairos && sh deploy/backup.sh >> /var/log/kairos-backup.log 2>&1
# NOT YET RUN: unverified.
set -eu
BACKUP_DIR="${BACKUP_DIR:-/srv/kairos-backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec -T mysql \
  sh -c 'mysqldump --single-transaction -ukairos -p"$MYSQL_PASSWORD" kairos' | gzip > "$BACKUP_DIR/kairos-$STAMP.sql.gz"
find "$BACKUP_DIR" -name 'kairos-*.sql.gz' -mtime +14 -delete
echo "Backup written: $BACKUP_DIR/kairos-$STAMP.sql.gz"
