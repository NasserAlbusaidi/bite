# One Dockerfile, several images (targets). Built by deploy/docker-compose.yml.
#   api, worker, migrate  Node + tsx running the TypeScript sources
#   menu                  guest menu (React Router SSR)
#   web                   Caddy: TLS, reverse proxy, back office + till static files
# Public addresses are baked into the client builds: rebuild after changing them.

FROM node:22-bookworm-slim AS deps
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile

# ---------------------------------------------------------------- server side
FROM deps AS api
ENV NODE_ENV=production PORT=3000 UPLOAD_DIR=/data/uploads
# A fresh volume takes this owner, so the API (user node) can write photos.
RUN mkdir -p /data/uploads && chown node:node /data/uploads
WORKDIR /app/apps/api
EXPOSE 3000
USER node
CMD ["npx", "tsx", "src/server.ts"]

FROM deps AS worker
ENV NODE_ENV=production
WORKDIR /app/apps/api
USER node
CMD ["npx", "tsx", "src/worker.ts"]

FROM deps AS migrate
ENV NODE_ENV=production
WORKDIR /app/apps/api
USER node
CMD ["npx", "tsx", "src/ops/migrate.ts"]

# ---------------------------------------------------------------- guest menu
FROM deps AS menu-build
ARG MENU_HOST
RUN test -n "$MENU_HOST" || (echo "MENU_HOST build arg is required" && exit 1)
# Behind Caddy the app sees http; let form actions from the public host through.
ENV BITE_MENU_ACTION_HOSTS=$MENU_HOST
RUN pnpm --filter @bite/menu build

FROM menu-build AS menu
ENV NODE_ENV=production PORT=3000
WORKDIR /app/apps/menu
EXPOSE 3000
USER node
CMD ["npx", "react-router-serve", "./build/server/index.js"]

# ---------------------------------------------------------------- static apps
FROM deps AS static-build
ARG API_HOST
ARG MENU_HOST
RUN test -n "$API_HOST" -a -n "$MENU_HOST" || (echo "API_HOST and MENU_HOST build args are required" && exit 1)
ENV VITE_API_URL=https://$API_HOST VITE_MENU_URL=https://$MENU_HOST
RUN pnpm --filter @bite/admin build && pnpm --filter @bite/pos build

FROM caddy:2.10-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=static-build /app/apps/admin/build/client /srv/admin
COPY --from=static-build /app/apps/pos/dist /srv/pos

# ---------------------------------------------------------------- backups
FROM postgres:16 AS backup
RUN apt-get update && apt-get install -y --no-install-recommends rclone curl ca-certificates \
	&& rm -rf /var/lib/apt/lists/*
COPY deploy/backup.sh /usr/local/bin/bite-backup
ENTRYPOINT ["bite-backup"]
CMD ["--daemon"]
