# syntax=docker/dockerfile:1
# One Dockerfile, three runtime targets: api, worker, web.
# Build:  docker build -f infra/docker/Dockerfile --target api .

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# ── Dependencies (cached on manifests + lockfile only) ────────────────────
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/ai/package.json packages/ai/
COPY packages/config/package.json packages/config/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# ── Build everything ──────────────────────────────────────────────────────
FROM deps AS build
# Baked into the Next.js rewrite; Caddy normally routes /api before it reaches Next.js.
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=$API_INTERNAL_URL
COPY . .
# prisma.config.ts requires DATABASE_URL even to generate the client; nothing connects at
# build time, so a placeholder for this step only (not baked into any image).
RUN export DATABASE_URL=postgresql://build:build@localhost:5432/build \
  && pnpm db:generate && pnpm turbo run build

# ── API: runs migrations on start, optional demo seed ─────────────────────
FROM base AS api
ENV NODE_ENV=production
COPY --from=build /app /app
COPY infra/docker/api-entrypoint.sh /usr/local/bin/api-entrypoint.sh
RUN chmod +x /usr/local/bin/api-entrypoint.sh
USER node
EXPOSE 4000
ENTRYPOINT ["api-entrypoint.sh"]

# ── Worker ────────────────────────────────────────────────────────────────
FROM base AS worker
ENV NODE_ENV=production
COPY --from=build /app /app
USER node
CMD ["node", "apps/worker/dist/index.js"]

# ── Web: Next.js standalone output only ───────────────────────────────────
FROM node:22-alpine AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
