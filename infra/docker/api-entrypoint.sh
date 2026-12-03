#!/bin/sh
# Applies pending (backward-compatible) migrations, optionally seeds the demo data, starts the API.
set -e
cd /app
pnpm --filter @resto/db db:deploy
if [ "$SEED_DEMO" = "true" ]; then
  pnpm --filter @resto/db db:seed
fi
exec node apps/api/dist/server.js
