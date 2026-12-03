# Architecture Context

## Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Monorepo | pnpm workspaces + Turborepo | One repo, shared packages, cached builds |
| Frontend | Next.js (App Router) + TypeScript | All four interfaces as route groups; UI only |
| Styling | Tailwind CSS v4 | Base theme + per-restaurant brand tokens |
| i18n | next-intl | EN (default), RW, FR |
| Client data | TanStack Query | Server state, cache, refetch on socket reconnect |
| Backend | Node.js + Express (TypeScript) | REST API — all business logic lives here |
| Realtime | Socket.IO | Order, kitchen, waiter and menu events |
| ORM / DB | Prisma + PostgreSQL | One database per restaurant instance |
| Jobs | Redis + BullMQ | Payment webhooks, notifications, reports, reconciliation |
| AI | LangGraph (JS) + OpenAI or Groq | Dining assistant, provider-agnostic `LlmProvider` |
| Validation | Zod (`packages/shared`) | Shared schemas for API input and forms |
| Testing | Vitest (unit/integration), Playwright (e2e) | |
| Linting | ESLint + Prettier | |
| Infra | Docker + Docker Compose on VPS, Caddy reverse proxy | One compose stack per restaurant, auto-HTTPS |

This is a **modular monolith**: one Express API, one Next.js app, one worker — no microservices. Each restaurant is a **dedicated deployment** of the same images with its own database, Redis namespace, domain and config. There is no shared multi-tenant database.

## Folder Structure

```text
apps/
├── web/                 Next.js app
│   └── src/
│       ├── app/[locale]/
│       │   ├── (customer)/t/[qrToken]/   menu, item, cart, checkout, order tracking
│       │   ├── (staff)/login/
│       │   ├── (staff)/kitchen/
│       │   ├── (staff)/waiter/
│       │   └── (staff)/admin/            menu, tables, staff, orders, payments, ai, analytics, settings
│       ├── components/ui/      generic primitives
│       ├── components/common/  shared composites
│       ├── features/<area>/    area-specific components + hooks
│       ├── lib/                api client, socket client, helpers
│       ├── i18n/               next-intl config + messages/{en,rw,fr}/*.json
│       └── styles/             globals.css + theme tokens
├── api/                 Express API + Socket.IO
│   └── src/
│       ├── modules/<module>/   router, service, repository, schemas, tests
│       ├── realtime/           socket server, rooms, event emitters
│       ├── middleware/         auth, rbac, rate limit, errors
│       ├── config/             restaurant config loader (zod-validated)
│       └── server.ts
└── worker/              BullMQ processors
packages/
├── db/                  Prisma schema, migrations, seed (demo restaurant)
├── shared/              types, zod schemas, enums (OrderStatus, Role), event names
├── ai/                  LangGraph graph, tools, prompts, LlmProvider adapters
└── config/              shared eslint/tsconfig/tailwind presets
infra/
├── docker/              Dockerfiles, compose template, Caddyfile template
└── scripts/             provision-restaurant, deploy, backup, restore
restaurants/<slug>/      per-instance config.json + assets (not committed with secrets)
context/                 these spec files
```

Import aliases: `@/` → `apps/*/src/`; packages imported as `@resto/db`, `@resto/shared`, `@resto/ai`.

## System Boundaries

- `apps/web` — UI and calls to the API/socket only. **No Prisma, no business logic, no Next.js API routes or server actions that write data.**
- `apps/api/modules/*` — each module owns its router → service → repository. Modules call each other through services, never another module's repository.
- `apps/worker` — async work only; reuses API services via `packages`, never Express routes.
- `packages/ai` — tools read data through injected service functions; the LLM never gets raw DB access.
- `packages/shared` — no runtime dependencies on apps.
- `restaurants/<slug>/` — data and branding, never code.
- `plan.md` — reference document; not imported by the app.

## API Modules

| Module | Owns |
| --- | --- |
| `auth` | staff login, sessions/JWT, roles |
| `restaurant` | settings, branding, hours, tax/service charge |
| `menu` | categories, items, modifier groups, availability |
| `tables` | tables, zones, QR tokens, waiter assignment, table sessions |
| `orders` | order lifecycle and status machine |
| `kitchen` | queue, stations, priorities |
| `service` | assistance requests, waiter actions |
| `payments` | `PaymentProvider` adapters, webhooks, reconciliation |
| `ai` | chat endpoint, conversation log, AI config |
| `analytics` | sales and operations aggregates |

## Data Model

Restaurant · User(role) · Table(qrToken, zone, assignedWaiterId) · TableSession · Category · MenuItem(price, tags, allergens, available, prepStation) · ModifierGroup/Modifier · Order(status, totals, source) · OrderItem(price + modifier snapshots) · Payment(provider, providerRef, status) · AssistanceRequest · AiConversation/AiMessage · AiConfig · AuditLog.

**Order status:** `PENDING_PAYMENT → PLACED → ACCEPTED → PREPARING → READY → SERVED → COMPLETED`, plus `CANCELLED`. Pay-first vs pay-after is per-restaurant config. Transitions are enforced in `orders` service only.

## Routing Model

| Path | Screen | Auth |
| --- | --- | --- |
| `/[locale]/t/[qrToken]` | Customer menu | QR token |
| `/[locale]/t/[qrToken]/cart`, `/checkout`, `/order/[orderId]` | Cart, checkout, tracking | QR token + session |
| `/[locale]/login` | Staff login | public |
| `/[locale]/kitchen` | Kitchen dashboard | kitchen, manager, owner |
| `/[locale]/waiter` | Waiter dashboard | waiter, manager, owner |
| `/[locale]/admin/*` | Admin dashboard | manager, owner |

API is served under `/api/v1/*`; sockets under `/socket.io`.

### API endpoints (implemented)

| Endpoint | Access |
| --- | --- |
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | public / public / staff |
| `GET /health` | public |
| `GET /menu` — customer view: visible categories + items (sold-out items stay listed with `available: false`), only the modifier groups those items use | public |
| `GET /menu/manage` — everything, including hidden | kitchen, manager, owner |
| `PUT /menu/items/:id/availability`, `PUT /menu/modifiers/:id/availability` — body `{ available }` | kitchen, manager, owner |
| `POST/PATCH/DELETE /menu/categories[/:id]` — delete returns 409 `CONFLICT` while items remain | manager, owner |
| `POST/PATCH/DELETE /menu/items[/:id]` — `modifierGroupIds` replaces links, in display order | manager, owner |
| `POST/PATCH/DELETE /menu/modifier-groups[/:id]`, `POST /menu/modifier-groups/:id/modifiers`, `PATCH/DELETE /menu/modifiers/:id` | manager, owner |

Menu price changes (`MenuItem.price`, `Modifier.priceDelta`) write an `AuditLog` row in the same transaction. Request/response shapes live in `packages/shared/src/schemas/menu.ts`.

Services emit realtime events through the `RealtimePublisher` interface (`apps/api/src/realtime/publisher.ts`), never Socket.IO directly; until the Socket.IO server is wired in, `server.ts` uses `noopPublisher`.

## Realtime Model

Rooms: `kitchen`, `waiters`, `waiter:{id}`, `table:{sessionId}`, `admin`. Events (names in `packages/shared`): `order.created`, `order.status_changed`, `order.ready`, `assistance.requested`, `assistance.resolved`, `menu.availability_changed`. Clients resync state over REST on reconnect.

## Internationalization Model

- Locales: `en` (default, fallback), `rw`, `fr`. Locale in URL prefix; detection: saved choice → browser → `en`.
- Menu content (item names/descriptions) is stored per locale in the DB; missing translations fall back to `en`.
- UI message files have identical keys across all three locales.

## External Services

- LLM provider — OpenAI or Groq; status: [LLM provider to confirm].
- Payments — first mobile money gateway: [Payment gateway to confirm]; cash/pay-at-table works without it.
- Error tracking (Sentry) and uptime monitoring — [Monitoring tools to confirm].

## Invariants

1. Business logic and DB access live only in `apps/api` and `apps/worker` — never in `apps/web`.
2. One codebase; restaurant differences come from `restaurants/<slug>/config.json` and feature flags, never from forks or `if (slug === …)` code.
3. The AI may only state menu items, prices and availability returned by its tools; cart changes it proposes require user confirmation.
4. Order status changes go through the `orders` service state machine only.
5. Payment webhooks are idempotent by `providerRef`; no card data is ever stored.
6. Prisma migrations are backward-compatible so instances can be upgraded one at a time.
7. No hardcoded user-facing text; brand colours only through tokens.
8. Unconfirmed facts stay bracketed placeholders until confirmed.
