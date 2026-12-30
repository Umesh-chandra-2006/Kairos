#!/bin/sh
# Updates the server to a new copy of the code, with a backup first. On the server:
#   sh /srv/kairos/deploy/update.sh ~/kairos.bundle
# Make the bundle on the laptop with:  git bundle create kairos.bundle one-kairos
set -eu
BUNDLE="$(realpath "${1:?Give the path to kairos.bundle}")"
cd "$(dirname "$0")/.."
git bundle verify "$BUNDLE" > /dev/null
git pull --ff-only "$BUNDLE" one-kairos
sh deploy/backup.sh
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
docker image prune -f > /dev/null
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env ps
echo "Updated to $(git log -1 --format='%h %s')"
