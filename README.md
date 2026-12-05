# RestaurantOS AI

QR-code ordering for restaurants. Guests scan their table's code, browse the menu (or ask an AI assistant), order and pay from their phone. The kitchen and waiters see each order live.

One codebase, installed separately for each restaurant: every restaurant gets its own Docker instance, database, domain, config and branding. It is not a shared multi-tenant SaaS. The first restaurants are in Kigali, Rwanda, so the customer menu and the assistant speak English, Kinyarwanda and French.

## What it does

| Who            | Screen          | What they can do                                                                                                                                                                          |
| -------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guest          | `/t/<qr-token>` | Browse the menu, chat with the AI assistant, order, pay online or at the table, track the order, call a waiter                                                                            |
| Kitchen        | `/kitchen`      | Live order queue: accept → preparing → ready, mark items sold out                                                                                                                         |
| Waiter         | `/waiter`       | Assigned tables, "order ready" and assistance alerts, mark served, record cash / mobile money / card payments                                                                             |
| Owner, manager | `/admin`        | Order history, menu and prices, tables and QR codes, staff accounts, payments with reconciliation and refunds, AI settings and conversation review, tax, service charge and opening hours |

All routes sit under a locale prefix (`/en`, `/rw`, `/fr`).

## Status

| Phase                                                         | Status                                      |
| ------------------------------------------------------------- | ------------------------------------------- |
| 0 · Foundations                                               | Done                                        |
| 1 · Ordering                                                  | Done                                        |
| 2 · AI assistant                                              | Done. Needs a live check with real LLM keys |
| 3 · Payments (Dodo Payments)                                  | Done. Needs a real Dodo test checkout       |
| 4 · Ops and pilot: deploy, backups, monitoring, first install | Not started                                 |
| 5 · Analytics and polish                                      | Not started                                 |

Kinyarwanda and French strings are drafts awaiting native review. Details, open questions and decisions are in [context/progress-tracker.md](context/progress-tracker.md).

## Stack

- **Monorepo:** pnpm workspaces and Turborepo, TypeScript throughout
- **Web:** Next.js 16, Tailwind CSS v4, TanStack Query, next-intl. UI only: no business logic or database access
- **API:** Node.js and Express 5, organised as router → service → repository; Zod validation
- **Data:** PostgreSQL 16 with Prisma; Redis 7 and BullMQ for background jobs
- **Realtime:** Socket.IO (server pushes events, clients only listen)
- **AI:** LangGraph agent. Groq is the main model and Claude Haiku the backup
- **Payments:** Dodo Payments for online checkout, plus payments recorded by staff
- **Tests:** Vitest and Playwright

## Repository layout

```
apps/
  web/        Next.js app: customer, kitchen, waiter and admin screens
  api/        Express API, Socket.IO server, payment webhooks
  worker/     BullMQ worker for background jobs
packages/
  shared/     Zod schemas, DTOs, pricing and event names used by web and api
  db/         Prisma schema, migrations, Demo Bistro seed
  ai/         Dining-assistant agent and LLM providers
  config/     Shared ESLint and TypeScript config
infra/docker/ Dockerfile, API entrypoint, Caddyfile
context/      Product, architecture, UI and code-standard docs; progress tracker
plan.md       Business and product plan
```

## Getting started

You need Node.js 22.12 or newer, pnpm (`corepack enable`) and Docker.

```bash
pnpm install
cp .env.example .env            # local values; real keys go here only
pnpm infra:up                   # Postgres on :5442, Redis on :6390
pnpm db:deploy                  # apply migrations
pnpm db:generate                # generate the Prisma client
pnpm db:seed                    # fictional "Demo Bistro": menu, tables, staff
pnpm dev                        # web on :3000, api on :4000, worker
```

Open <http://localhost:3000/en/login> and sign in as one of the seeded staff, using `SEED_STAFF_PASSWORD` from `.env`:

| Role    | Email                      |
| ------- | -------------------------- |
| Owner   | `owner@demo-bistro.test`   |
| Manager | `manager@demo-bistro.test` |
| Kitchen | `kitchen@demo-bistro.test` |
| Waiter  | `waiter@demo-bistro.test`  |

To open the guest menu, go to **Admin → Tables** and open a table's QR link.

### Running the whole stack in Docker

```bash
cp .env.example .env    # JWT_SECRET and SEED_STAFF_PASSWORD are required
docker compose up --build
```

The app is then at <http://localhost:8080>, served through Caddy. The API container applies migrations and seeds the demo data when it starts.

## Configuration

All settings come from environment variables; [.env.example](.env.example) lists each one with comments. Never commit `.env`.

- **Restaurant:** `RESTAURANT_CONFIG_PATH` points to the restaurant's JSON config (name, currency, languages, branding, pay-first or pay-after, feature flags). The demo config is [packages/db/seed/demo-bistro/config.json](packages/db/seed/demo-bistro/config.json). Real restaurants' configs and assets go in `restaurants/<slug>/`.
- **AI assistant (optional):** `GROQ_API_KEY` and/or `ANTHROPIC_API_KEY`. With both set, `LLM_PRIMARY` answers and the other takes over if it fails. With neither, the assistant is off. Run `pnpm --filter @resto/ai smoke` to check the keys work.
- **Online payments (optional):** `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY` and `DODO_PRODUCT_ID` (a "Pay What You Want" product). If the restaurant's currency differs from `DODO_CHARGE_CURRENCY`, `DODO_EXCHANGE_RATE` is also needed. Point Dodo's webhook at `<your domain>/api/v1/payments/webhooks/dodo`. If any of these is missing, guests pay at the table and staff record the payment.

## Commands

| Command                             | What it does                            |
| ----------------------------------- | --------------------------------------- |
| `pnpm dev`                          | Run web, api and worker in watch mode   |
| `pnpm build`                        | Build every package                     |
| `pnpm test`                         | Run unit and integration tests (Vitest) |
| `pnpm e2e`                          | Run the Playwright order-flow test      |
| `pnpm lint` / `pnpm typecheck`      | ESLint / TypeScript checks              |
| `pnpm format`                       | Format with Prettier                    |
| `pnpm db:migrate`                   | Create a migration during development   |
| `pnpm db:deploy` / `pnpm db:seed`   | Apply migrations / reseed demo data     |
| `pnpm infra:up` / `pnpm infra:down` | Start / stop Postgres and Redis         |

## Contributing

Read [AGENTS.md](AGENTS.md) and the files in [context/](context/) before changing anything. They set the architecture boundaries (for example, no database access from Next.js), UI conventions and code standards. Update [context/progress-tracker.md](context/progress-tracker.md) after each meaningful change.
