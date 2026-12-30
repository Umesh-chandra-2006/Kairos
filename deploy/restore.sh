#!/bin/bash
# Puts a backup back and repeats the deletions people made after it. On the server:
#   bash /srv/kairos/deploy/restore.sh /srv/kairos-backups/kairos-<date>.sql.gz
# It first saves the current data as a new backup, shows what will change, and asks. Lost: anything recorded and anyone
# who signed up after the backup. Everyone has to log in again. RESTORE_DB is for trying it on another database.
set -euo pipefail
cd "$(dirname "$0")/.."
FILE="${1:?Give the backup file, for example /srv/kairos-backups/kairos-20270101-030001.sql.gz}"
DB="${RESTORE_DB:-kairos}"; NOW=kairos_restore_now; OLD=kairos_restore_old
k() { docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env "$@"; }
load() { k exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$0"' "$1"; }
sql() { k exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -e "$0"' "$1" </dev/null; }
dump() { k exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --set-gtid-purged=OFF "$0"' "$1" </dev/null; }
drop() { sql "DROP DATABASE IF EXISTS $NOW; DROP DATABASE IF EXISTS $OLD"; }
stopped=0
finish() {
  code=$?
  drop || echo "The two temporary copies are still there: run this script again, or drop $NOW and $OLD." >&2
  if [ $code -ne 0 ] && [ $stopped = 1 ]; then echo "STOPPED HALFWAY. Kairos is off on purpose. The data from before is in the newest file in /srv/kairos-backups." >&2; fi
}
trap finish EXIT

[ "$(gzip -dc "$FILE" | tail -n 1 | grep -c 'Dump completed')" -eq 1 ] || { echo "This backup is not complete: $FILE" >&2; exit 1; }
if [ "$DB" = kairos ]; then
  read -r -p "Kairos goes off while this runs. Type YES to go on: " answer; [ "$answer" = YES ] || { echo "Nothing changed."; exit 1; }
  k stop api; sh deploy/backup.sh
fi
undo() { if [ "$DB" = kairos ]; then k start api; fi; echo "Nothing changed."; exit 1; }
drop; sql "CREATE DATABASE $NOW; CREATE DATABASE $OLD"
dump "$DB" | load $NOW
gzip -dc "$FILE" | load $OLD
cols() { sql "SET SESSION group_concat_max_len=1000000; SELECT MD5(GROUP_CONCAT(CONCAT(TABLE_NAME,'.',COLUMN_NAME) ORDER BY TABLE_NAME, ORDINAL_POSITION)) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='$1'"; }
[ "$(cols $NOW)" = "$(cols $OLD)" ] || { echo "This backup is from an older version of the database. Ask for help before restoring it."; undo; }

GONE="SELECT o.id FROM $OLD.users o LEFT JOIN $NOW.users n ON n.id=o.id AND n.createdAt=o.createdAt WHERE n.id IS NULL"
echo "Accounts in the backup: $(sql "SELECT COUNT(*) FROM $OLD.users"), now: $(sql "SELECT COUNT(*) FROM $NOW.users")"
echo "Accounts deleted since, will be deleted again: $(sql "SELECT COUNT(*) FROM ($GONE) g")"
echo "Recordings deleted since, will be deleted again: $(sql "SELECT COUNT(*) FROM $NOW.takes n JOIN $OLD.takes o ON o.id=n.id WHERE n.deletedAt IS NOT NULL AND o.deletedAt IS NULL")"
echo "Accounts made since, will be LOST: $(sql "SELECT COUNT(*) FROM $NOW.users n LEFT JOIN $OLD.users o ON o.id=n.id WHERE o.id IS NULL")"
echo "Recordings made since, will be LOST: $(sql "SELECT COUNT(*) FROM $NOW.takes n LEFT JOIN $OLD.takes o ON o.id=n.id WHERE o.id IS NULL")"
read -r -p "Type RESTORE to do it: " answer; [ "$answer" = RESTORE ] || undo

# The deletions go into the copy first, so what people deleted never comes back into the real database.
sql "DELETE FROM $OLD.users WHERE id IN (SELECT id FROM ($GONE) g);
REPLACE INTO $OLD.takes SELECT n.* FROM $NOW.takes n JOIN $OLD.takes o ON o.id=n.id WHERE n.deletedAt IS NOT NULL;
UPDATE $OLD.events e JOIN $OLD.takes t ON t.id=e.takeId SET e.meta=NULL WHERE t.deletedAt IS NOT NULL AND e.type IN ('grade','grade_held');
UPDATE $OLD.users o JOIN $NOW.users n ON n.id=o.id SET o.graderReviewAt=NULL WHERE n.graderReviewAt IS NULL;
DELETE FROM $OLD.deleted_accounts; INSERT INTO $OLD.deleted_accounts SELECT * FROM $NOW.deleted_accounts;
DELETE FROM $OLD.stt_deletions; INSERT INTO $OLD.stt_deletions SELECT * FROM $NOW.stt_deletions;
DELETE FROM $OLD.refresh_tokens;"
stopped=1
dump $OLD | load "$DB"
if [ "$DB" = kairos ]; then k start api; fi
stopped=0
echo "Done. Accounts: $(sql "SELECT COUNT(*) FROM $DB.users"), recordings: $(sql "SELECT COUNT(*) FROM $DB.takes")"
