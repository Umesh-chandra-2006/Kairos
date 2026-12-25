#!/bin/sh
# Daily database backup, kept for 14 days. Run from the repo root on the server; setup-server.sh
# adds it to cron at 03:00 server time. Restore: see deploy/README.md.
set -eu
cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-/srv/kairos-backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/kairos-$STAMP.sql.gz"
# --no-tablespaces: the app's MySQL user may not dump tablespaces, and they are not needed.
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec -T mysql \
  sh -c 'mysqldump --single-transaction --no-tablespaces --routines -ukairos -p"$MYSQL_PASSWORD" kairos' \
  | gzip > "$OUT.part"
# A dump that ends early must not replace a good one.
if [ "$(gzip -dc "$OUT.part" | tail -n 1 | grep -c 'Dump completed')" -ne 1 ]; then
  echo "Backup FAILED: the dump did not complete" >&2
  rm -f "$OUT.part"
  exit 1
fi
mv "$OUT.part" "$OUT"
find "$BACKUP_DIR" -name 'kairos-*.sql.gz' -mtime +14 -delete
echo "Backup written: $OUT ($(du -h "$OUT" | cut -f1))"
