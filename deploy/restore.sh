#!/usr/bin/env bash
# Restore a Bite backup into the running stack. DESTROYS the current data.
#
#   deploy/restore.sh backups/bite-20261201-2300.dump [backups/uploads-....tar.gz]
#
# Stops the API, worker and menu, recreates the database from the dump,
# puts the photos back, runs migrations (in case the dump is older than the
# code) and starts everything again. On a NEW server, start postgres and run
# `migrate` once first, so the bite_app / bite_system roles exist.
set -euo pipefail
cd "$(dirname "$0")"
dump=${1:?usage: restore.sh <bite-*.dump> [uploads-*.tar.gz]}
photos=${2:-}
# COMPOSE overrides the command, e.g. to add a -f override file.
dc() { ${COMPOSE:-docker compose -f docker-compose.yml --env-file .env} "$@"; }

read -r -p "This replaces ALL data in the bite database. Type RESTORE: " ok
[ "$ok" = "RESTORE" ] || { echo "cancelled"; exit 1; }

dc stop api worker menu
dc exec -T postgres psql -U postgres -d postgres -c "drop database if exists bite with (force)"
dc exec -T postgres psql -U postgres -d postgres -c "create database bite"
dc exec -T postgres pg_restore -U postgres --exit-on-error -d bite < "$dump"
if [ -n "$photos" ]; then
	dc run --rm -T --no-deps --user root --entrypoint sh -v "$(realpath "$photos")":/tmp/u.tgz:ro api \
		-c 'rm -rf /data/uploads/* && tar -xzf /tmp/u.tgz -C /data'
fi
dc run --rm migrate
dc up -d
echo "restored $(basename "$dump")"
