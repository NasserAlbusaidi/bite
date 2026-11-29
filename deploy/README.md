# Running Bite in production

One server runs everything with Docker Compose: Postgres, the API, the
background worker, the guest menu, Caddy (HTTPS, back office and browser
till) and a nightly backup. Enough for the first restaurants; split it up
when it isn't.

## What you need

- A Linux server with Docker (2 vCPU, 4 GB RAM, 40 GB disk is plenty for one
  café). Pick a region close to Oman (Bahrain, UAE) and check data residency
  for the restaurant's guests (PDPL).
- Four DNS A records pointing at it, e.g. `api.bite.om`, `bite.om` (guest
  menu), `admin.bite.om`, `pos.bite.om`. The admin and API must share the
  parent domain so the sign-in cookie works.
- Somewhere off the server for backups: a Cloudflare R2 or Backblaze B2
  bucket (anything rclone speaks).
- Optional but cheap: an uptime monitor (UptimeRobot, Better Stack) on
  `https://api.bite.om/health`, and a healthchecks.io check for backups.

## First start

```sh
git clone https://github.com/NasserAlbusaidi/bite && cd bite
cp deploy/.env.example deploy/.env    # fill in every value; openssl rand -base64 48 for secrets
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

`migrate` creates the database roles and runs the migrations, then the API,
worker and menu start. Caddy fetches certificates on the first request.
Check: `curl https://api.bite.om/health` → `{"ok":true}`.

Make yourself a Bite operator, then sign in at `https://admin.bite.om` and
open `/platform` to create the restaurant:

```sh
docker compose -f deploy/docker-compose.yml --env-file deploy/.env run --rm \
  -e PLATFORM_ADMIN_PASSWORD='a long password' migrate npx tsx src/ops/platform-admin.ts you@bite.om
```

Give the restaurant's branch the **same slug** its old printed QR stickers
use (`/menu/{slug}` redirects to the new menu).

Tablets: the browser till is at `https://pos.bite.om` (it keeps its data in
the browser between reloads). The Android/iPad app needs
`VITE_API_URL=https://api.bite.om` at build time.

## Every day

- Logs: `docker compose -f deploy/docker-compose.yml logs -f api` (JSON, one
  line per request with a `reqId`; the same id is in the `x-request-id`
  response header). Errors are `"level":"error"` with a stack. Docker keeps
  200 MB per service.
- Update: `git pull && docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build`.
  Migrations run first; tablets keep selling offline during the restart.

## Backups

The `backup` service dumps the database and the product photos every night
(23:00 UTC, 3 AM Muscat), restores the dump into a scratch database to prove
it works, keeps 14 days in `deploy/backups/` and copies each file to
`BACKUP_RCLONE_REMOTE`. **Without a remote, losing the server loses the
backups too.** Run one now: `docker compose ... exec backup bite-backup`.

Restore (replaces all data; asks first):

```sh
cd deploy && ./restore.sh backups/bite-YYYYMMDD-HHMM.dump backups/uploads-YYYYMMDD-HHMM.tar.gz
```

On a fresh server: first start, then restore. The roles must exist before
the dump is loaded, which the first start does.

## Not covered yet

- Error alerts (Sentry or similar): errors are in the logs only.
- Email: no password reset by email yet. A forgotten owner password needs a manual reset.
- Running more than one API process: realtime and rate limits are in memory.
