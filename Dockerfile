# --- web build ---------------------------------------------------------------
FROM node:22.22.0-slim AS web
WORKDIR /web
RUN corepack enable
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN rm -rf public/data && pnpm build

# --- caddy binary ------------------------------------------------------------
FROM caddy:2.10.2 AS caddy

# --- runtime -----------------------------------------------------------------
FROM python:3.13.5-slim
ENV PYTHONUNBUFFERED=1 \
    HL_OUT_DIR=/data/public \
    HL_CACHE_DIR=/data/cache \
    RUN_AT_UTC=00:30
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/hl_delisting ./hl_delisting
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY --from=web /web/dist /srv/web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/start.sh /start.sh
RUN chmod +x /start.sh
EXPOSE 8080
CMD ["/start.sh"]
