#!/bin/sh
# CollabFlow backup wrapper — see scripts/backup.js
#   Local:            ./scripts/backup.sh
#   Inside container: docker compose exec app node scripts/backup.js
set -e
cd "$(dirname "$0")/.."
exec node scripts/backup.js "$@"
