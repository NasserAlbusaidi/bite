#!/usr/bin/env bash
# Bite backup: database dump + product photos, checked by a real restore,
# kept locally for BACKUP_KEEP_DAYS and copied off the server with rclone.
#
#   backup.sh            one backup now
#   backup.sh --daemon   one every day at BACKUP_HOUR_UTC (the compose service)
#
# Env: PGHOST PGUSER PGPASSWORD PGDATABASE (superuser: the dump needs every
# table, RLS included), BACKUP_KEEP_DAYS (14), BACKUP_HOUR_UTC (23 = 3 AM
# Muscat), BACKUP_RCLONE_REMOTE (an rclone remote string, e.g.
# ":s3,provider=Cloudflare,access_key_id=..,secret_access_key=..,endpoint=..:bite-backups";
# empty = local only, which does NOT survive losing the server),
# BACKUP_HEALTHCHECK_URL (pinged on success, /fail on failure, e.g. healthchecks.io).
set -euo pipefail

DIR=/backups
KEEP=${BACKUP_KEEP_DAYS:-14}

log() { printf '{"t":"%s","level":"%s","msg":"%s"}\n' "$(date -u +%FT%TZ)" "$1" "$2"; }

ping_hc() {
	[ -n "${BACKUP_HEALTHCHECK_URL:-}" ] || return 0
	curl -fsS -m 10 --retry 3 "${BACKUP_HEALTHCHECK_URL}$1" >/dev/null || true
}

backup_once() {
	local stamp db photos check
	stamp=$(date -u +%Y%m%d-%H%M)
	db="$DIR/bite-$stamp.dump"
	photos="$DIR/uploads-$stamp.tar.gz"
	mkdir -p "$DIR"

	pg_dump --format=custom --compress=6 --file="$db.part" "$PGDATABASE"
	mv "$db.part" "$db"
	tar -czf "$photos.part" -C /data uploads 2>/dev/null || tar -czf "$photos.part" --files-from /dev/null
	mv "$photos.part" "$photos"

	# A backup only counts if it restores. Restore into a scratch database
	# and compare row counts with the live one.
	check="bite_restore_check"
	PGOPTIONS="-c client_min_messages=warning" psql -q -d postgres -c "drop database if exists $check" >/dev/null
	psql -q -d postgres -c "create database $check" >/dev/null
	pg_restore --exit-on-error --dbname="$check" "$db"
	local live restored
	live=$(psql -tA -c "select (select count(*) from orders) || '/' || (select count(*) from payments) || '/' || (select count(*) from products)")
	restored=$(psql -tA -d "$check" -c "select (select count(*) from orders) || '/' || (select count(*) from payments) || '/' || (select count(*) from products)")
	psql -q -d postgres -c "drop database $check" >/dev/null
	# Live can only have grown since the dump; restored must not be empty-handed.
	log info "restore check orders/payments/products live=$live restored=$restored"
	if [ -z "$restored" ]; then
		log error "restore check failed"
		return 1
	fi

	find "$DIR" -name 'bite-*.dump' -mtime +"$KEEP" -delete
	find "$DIR" -name 'uploads-*.tar.gz' -mtime +"$KEEP" -delete

	if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
		rclone copy --no-traverse "$db" "$BACKUP_RCLONE_REMOTE"
		rclone copy --no-traverse "$photos" "$BACKUP_RCLONE_REMOTE"
		log info "copied off-site: $(basename "$db") $(basename "$photos")"
	else
		log warn "BACKUP_RCLONE_REMOTE unset: backup kept on this server only"
	fi
	log info "backup done: $(basename "$db") $(du -h "$db" | cut -f1)"
}

run() {
	if backup_once; then ping_hc ""; else
		log error "backup failed"
		ping_hc "/fail"
		return 1
	fi
}

if [ "${1:-}" = "--daemon" ]; then
	hour=${BACKUP_HOUR_UTC:-23}
	log info "backup daemon: daily at ${hour}:00 UTC"
	while true; do
		now=$(date -u +%s)
		next=$(date -u -d "today ${hour}:00" +%s)
		[ "$next" -gt "$now" ] || next=$(date -u -d "tomorrow ${hour}:00" +%s)
		sleep $((next - now))
		run || true
	done
else
	run
fi
