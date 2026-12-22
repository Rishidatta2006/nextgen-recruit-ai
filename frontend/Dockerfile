# ════════════════════════════════════════════════════════════════════════════════
# NextGenRecruit Frontend — Production Static Build + Caddy Reverse Proxy
# ════════════════════════════════════════════════════════════════════════════════
# Builds the Vite React bundle with VITE_API_BASE_URL=/api (same-origin) and
# serves static assets + SPA fallback + /api reverse proxy through Caddy.
# Never passes VITE_VISUAL_PREVIEW=true.
# ════════════════════════════════════════════════════════════════════════════════

FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

COPY . .
RUN npm run build

FROM caddy:2-alpine AS runtime

COPY --from=builder /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 80
EXPOSE 443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:80/api/health || exit 1
