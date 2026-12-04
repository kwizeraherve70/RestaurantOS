#!/bin/sh
# Applies pending (backward-compatible) migrations, optionally seeds the demo data, starts the API.
# Calls the installed Prisma CLI directly: pnpm is not in the image, and going through corepack
# would download it on every fresh container start (slow, and fails without internet).
set -e
cd /app/packages/db
# `prisma db seed` runs `tsx seed/index.ts` through a shell, so the package bins must be on PATH.
export PATH="/app/packages/db/node_modules/.bin:$PATH"
prisma migrate deploy
if [ "$SEED_DEMO" = "true" ]; then
  prisma db seed
fi
cd /app
exec node apps/api/dist/server.js
