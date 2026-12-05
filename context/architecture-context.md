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
| Jobs | Redis + BullMQ | Notifications, reports (payment webhooks are handled inline by the API) |
| AI | LangGraph (JS) + Groq (primary) and Anthropic Claude (backup) | Dining assistant, provider-agnostic `LlmProvider` |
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
| `kitchen` | queue, stations, priorities — *not a separate module yet*: in Phase 1 the kitchen screen uses the `orders` API (`GET /orders?status=…`, `POST /orders/:id/status`) and `menu` availability; split it out when per-line/station control is needed |
| `service` | assistance requests (call waiter / bill / help), waiter acknowledge/resolve |
| `payments` | `PaymentGateway` adapters (Dodo Payments), signed webhooks, staff-recorded payments, refunds, reconciliation |
| `ai` | guest chat, conversation log + review, AI config; raises `AI_HANDOFF` assistance requests through `service` |
| `analytics` | sales and operations aggregates |

## Data Model

Restaurant · User(role) · Table(qrToken, zone, assignedWaiterId) · TableSession · Category · MenuItem(price, tags, allergens, available, prepStation) · ModifierGroup/Modifier · Order(status, totals, source) · OrderItem(price + modifier snapshots) · Payment(provider, providerRef, status) · AssistanceRequest · AiConversation/AiMessage · AiConfig · AuditLog.

**Order status:** `PENDING_PAYMENT → PLACED → ACCEPTED → PREPARING → READY → SERVED → COMPLETED`, plus `CANCELLED`. Pay-first vs pay-after is per-restaurant config. Transitions are enforced in `orders` service only.

Who may make each transition (`apps/api/src/modules/orders/order-state-machine.ts`, tested as a full matrix):

| From → To | Allowed |
| --- | --- |
| `PENDING_PAYMENT → PLACED` | system (payments) only |
| `PLACED → ACCEPTED → PREPARING → READY` | kitchen, manager, owner |
| `READY → SERVED → COMPLETED` | waiter, manager, owner |
| `PENDING_PAYMENT → CANCELLED` | guest, system, manager, owner |
| `PLACED → CANCELLED` | guest, kitchen, manager, owner |
| `ACCEPTED → CANCELLED` | kitchen, manager, owner |
| `PREPARING / READY / SERVED → CANCELLED` | manager, owner |

No step may be skipped; `COMPLETED` and `CANCELLED` are final. Staff must give a reason to cancel; every cancellation writes `order.cancelled` to `AuditLog`. Transitions are compare-and-set on the current status, so of two simultaneous identical updates one gets 409. Order lines follow the order (`PREPARING`/`READY`/`SERVED`/`CANCELLED`) until the kitchen module adds per-line control.

New orders start `PLACED`, or `PENDING_PAYMENT` only when `ordering.paymentMode` is `PAY_FIRST` **and** online payments are effectively on (`features.onlinePayments` and a fully configured gateway; otherwise pay-first falls back to paying at the table). The payments service moves a `PENDING_PAYMENT` order to `PLACED` (as `system`) once `amountPaid ≥ total`, whatever the method. Guests cannot cancel an order with `amountPaid > 0`. Prices, names and chosen options are snapshotted on `OrderItem`; totals come from `calculateOrderTotals` in `packages/shared/src/pricing.ts` (service charge and tax both on the subtotal, half-up rounding to whole units, tax-inclusive prices report but do not add tax), using the `Restaurant` row's `taxRateBps`, `serviceChargeBps`, `pricesIncludeTax`.

## Routing Model

| Path | Screen | Auth |
| --- | --- | --- |
| `/[locale]/t/[qrToken]` | Customer menu (item sheet, cart bar, call waiter) | QR token → joins the table session |
| `/[locale]/t/[qrToken]/cart` | Cart + checkout (totals from `calculateOrderTotals`, idempotent submit) | guest session |
| `/[locale]/t/[qrToken]/orders` | Live tracking of the session's orders | guest session |
| `/[locale]/login` | Staff login | public |
| `/[locale]/kitchen`, `/[locale]/kitchen/availability` | Kitchen queue (New · Preparing · Ready); sold-out switches | kitchen, manager, owner |
| `/[locale]/waiter` | Waiter dashboard | waiter, manager, owner |
| `/[locale]/admin`, `/admin/menu`, `/admin/tables` | Admin overview; menu + options editor; tables, waiter assignment, QR codes | manager, owner |
| `/[locale]/admin/ai`, `/admin/ai/conversations[/:id]` | AI assistant settings; conversation log review (tool calls, flags, tokens) | manager, owner |
| `/[locale]/admin/payments` | Payments, reconciliation, refunds/voids | manager, owner |
| `/[locale]/admin/orders` | Order history (filters, paging) and order detail with cancel | manager, owner |
| `/[locale]/admin/staff` | Staff accounts: add, edit, roles, deactivate, reset password | manager, owner (managers: kitchen/waiter accounts only) |
| `/[locale]/admin/settings` | Tax, service charge, opening hours; read-only installation setup | manager, owner |

API is served under `/api/v1/*`; sockets under `/socket.io` (no trailing slash; `addTrailingSlash: false` on both ends). In dev, Next.js rewrites both to the API; in Docker, Caddy does.

QR codes encode `<origin>/t/<qrToken>` without a locale, so the guest's browser language is picked.

### API endpoints (implemented)

| Endpoint | Access |
| --- | --- |
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | public / public / staff |
| `GET /health` | public |
| `GET /restaurant` — name, currency, timezone, locales, effective payment mode, pricing settings | public |
| `GET /staff?role=` — active staff (id, name, role) for pickers | manager, owner |
| `GET /staff/manage` (every account, contact, status, last sign-in, assigned tables), `POST /staff` `{ name, email, phone?, role, password ≥10 }`, `PATCH /staff/:id` `{ name?, email?, phone?, role?, active? }`, `POST /staff/:id/password` `{ password }` (204) — 409 on a duplicate email; 403 when a manager targets an owner/manager or gives those roles, or anyone changes their own role / deactivates themselves | manager, owner |
| `GET /restaurant/settings` (pricing, opening hours, read-only config summary), `PUT /restaurant/settings` `{ taxRateBps?, serviceChargeBps? (0–5000), pricesIncludeTax?, openingHours? }` | manager, owner |
| `GET /menu` — customer view: visible categories + items (sold-out items stay listed with `available: false`), only the modifier groups those items use | public |
| `GET /menu/manage` — everything, including hidden | kitchen, manager, owner |
| `PUT /menu/items/:id/availability`, `PUT /menu/modifiers/:id/availability` — body `{ available }` | kitchen, manager, owner |
| `POST/PATCH/DELETE /menu/categories[/:id]` — delete returns 409 `CONFLICT` while items remain | manager, owner |
| `POST/PATCH/DELETE /menu/items[/:id]` — `modifierGroupIds` replaces links, in display order | manager, owner |
| `POST/PATCH/DELETE /menu/modifier-groups[/:id]`, `POST /menu/modifier-groups/:id/modifiers`, `PATCH/DELETE /menu/modifiers/:id` | manager, owner |

| `GET /tables` — tables with assigned waiter and open session; never QR tokens | waiter, manager, owner |
| `POST /tables/:id/close-session` — 409 if none open | waiter, manager, owner |
| `GET /tables/manage` (includes `qrToken`), `POST /tables`, `PATCH /tables/:id`, `POST /tables/:id/rotate-qr`, `DELETE /tables/:id` (409 once the table has history — deactivate instead) | manager, owner |
| `GET /tables/by-token/:qrToken` — guest table lookup, no side effects; unknown and inactive tables both 404 | public, rate-limited |
| `POST /tables/by-token/:qrToken/session` — join the table's open session or open one; sets the `resto_guest` cookie | public, rate-limited |
| `GET /tables/guest/session` — current guest table + session | guest cookie |

| `POST /orders/guest` — place an order for the guest's session; body `{ items: [{ menuItemId, quantity, modifierIds, notes? }], notes?, clientRequestId? }`; client prices are ignored; 201 new / 200 replay of the same `clientRequestId`; `ITEM_UNAVAILABLE` (409, details name the item/option) when sold out or off the menu | guest cookie, rate-limited 30/min/IP |
| `GET /orders/guest`, `GET /orders/guest/:id`, `POST /orders/guest/:id/cancel` — own session only; others' orders 404 | guest cookie |
| `GET /orders` — `?status=A,B&tableId&tableSessionId&includeFinished&limit` (default: unfinished, oldest first) | kitchen, waiter, manager, owner |
| `GET /orders/history` — `?status=A,B&tableId&number&from&to&before&limit` (all statuses, newest first, ≤100 per page; `nextCursor` = id to pass as `before`) | manager, owner |
| `GET /orders/:id`, `POST /orders/:id/status` `{ status, reason? }` — role rules from the state machine | kitchen, waiter, manager, owner |

| `POST /service/guest/requests` `{ type: CALL_WAITER \| BILL \| HELP, note? }` — 201 new; 200 returns the session's already-active request of that type (no duplicates) | guest cookie, rate-limited 30/min/IP |
| `GET /service/guest/requests` — own session's requests | guest cookie |
| `GET /service/requests` — open + acknowledged requests of tables still seated | waiter, manager, owner |
| `POST /service/requests/:id/acknowledge` (OPEN → ACKNOWLEDGED), `POST /service/requests/:id/resolve` (OPEN/ACKNOWLEDGED → RESOLVED) — compare-and-set, 409 if already moved; records `handledBy` | waiter, manager, owner |

| `POST /payments/guest/checkout` `{ orderId, returnPath }` — opens (or reuses for 20 min) a gateway checkout for the amount due; `returnPath` must be `/<locale>/t/<qrToken>/orders`; 503 `PAYMENT_UNAVAILABLE`, 409 `NOTHING_TO_PAY` | guest cookie, rate-limited 20/min/IP |
| `GET /payments/guest/:id` — re-checks a pending online payment with the gateway | guest cookie, 60/min/IP |
| `POST /payments/webhooks/dodo` — raw body, Standard Webhooks signature (401 otherwise); each `webhook-id` applied once | gateway |
| `GET /payments/orders/:orderId`, `POST /payments/orders/:orderId` `{ method: CASH \| MOBILE_MONEY \| CARD, amount ≤ due, note? }` | waiter, manager, owner |
| `GET /payments?status&method&orderId&from&to&limit` (default last 24 h; per-method totals of succeeded payments), `GET /payments/reconciliation`, `POST /payments/:id/sync`, `POST /payments/:id/void` `{ reason }` (manual only), `POST /payments/:id/refund` `{ reason }` (online only, full) | manager, owner |

Payment events: `payment.updated` (full payment) → `admin`, waiter room, `table:{sessionId}`.

| `GET /ai/guest/chat` — `{ enabled, conversationId, messages, remainingMessages }` (guest-visible messages only) | guest cookie |
| `POST /ai/guest/chat` `{ message (≤500), locale, cart }` — one assistant turn; returns new messages (with cart proposals), `handoff`, `remainingMessages`. 503 `AI_UNAVAILABLE` (off / no provider / turn failed — nothing stored), 429 `AI_LIMIT_REACHED`, 409 `AI_BUSY` (a turn is already running for the session) | guest cookie, rate-limited 20/min/IP |
| `GET /ai/config`, `PUT /ai/config` — persona, tone, languages, upsell rules, featured dish ids (must exist), forbidden topics, `maxMessagesPerSession`; response also lists configured providers in order | manager, owner |
| `GET /ai/conversations?limit&before` (newest first, cursor = `lastMessageAt`, counts of guest messages / flagged / handoffs), `GET /ai/conversations/:id` (full log incl. tool rows) | manager, owner |

Assistance events: `assistance.requested`, `assistance.acknowledged`, `assistance.resolved` (full request) → waiter room, `admin`, `table:{sessionId}`.

`POST /tables/:id/close-session` returns 409 (`details.unfinishedOrders`) while the session has orders that are not `COMPLETED` or `CANCELLED`.

Order events: `order.created` (full order) → `admin` + `table:{sessionId}` on creation, and → `kitchen` + the waiter room once the order is `PLACED`; `order.status_changed` → `kitchen`, `admin`, waiter room, `table:{sessionId}`; `order.ready` → waiter room. The waiter room is `waiter:{assignedWaiterId}`, or `waiters` when the table has no assigned waiter.

Menu price changes (`MenuItem.price`, `Modifier.priceDelta`) write an `AuditLog` row in the same transaction.

**Staff accounts** (`auth` module, `staff.service.ts`): owners manage every account; managers only kitchen and waiter accounts and can only give those roles (`manageableRoles` in `@resto/shared`). Nobody changes their own role or deactivates themselves, so an active owner always remains. Sessions are re-checked on every request (deactivation and role changes apply at once); a password reset sets `User.passwordChangedAt` and sessions issued before it are rejected. A waiter who is deactivated or given another role is first taken off their tables (`tablesService.releaseWaiter`) so new orders go to the `waiters` room. Audited: `staff.created`, `staff.updated` (changed fields), `staff.password_reset`, `restaurant.settings_updated`.

**Restaurant settings:** tax, service charge, prices-include-tax and opening hours (`{ mon…sun: [{ open, close }] }`, HH:MM in the restaurant time zone, ≤3 intervals a day, close before open = past midnight; stored only, not enforced yet) live on the `Restaurant` row and are edited in admin. Identity, branding, payment mode and feature flags stay in the config file (invariant 2). Request/response shapes live in `packages/shared/src/schemas/menu.ts`.

**Guest sessions:** scanning a QR code joins the table's single open `TableSession` (a row lock on the table serialises concurrent scans, so a party always shares one session). The guest gets an anonymous JWT in the httpOnly `resto_guest` cookie (issuer `restaurantos-guest`, audience = restaurant slug, 12 h), issued by the auth service; staff and guest tokens are never interchangeable. `requireGuestSession` re-checks on every request that the session is still OPEN and the table active, so closing a session or deactivating a table cuts guests off immediately. QR tokens are 18 random bytes (base64url, 24 chars); rotating one is audited (`table.qr_rotated`) and only stops the printed code — seated guests keep their session.

Services emit realtime events through the `RealtimePublisher` interface (`apps/api/src/realtime/publisher.ts`), never Socket.IO directly. `apps/api/src/realtime/socket-server.ts` provides the Socket.IO implementation.

## Realtime Model

Rooms: `kitchen`, `waiters`, `waiter:{id}`, `table:{sessionId}`, `admin`. Events (names in `packages/shared`): `order.created`, `order.status_changed`, `order.ready`, `assistance.requested`, `assistance.acknowledged`, `assistance.resolved`, `menu.availability_changed`.

- **Auth on connect** (same httpOnly cookies as REST, same origin, no CORS): a valid `resto_session` makes a staff socket; otherwise a valid `resto_guest` whose session is still OPEN makes a guest socket; anything else is refused with `UNAUTHENTICATED`.
- **Rooms by role:** kitchen → `kitchen`; waiter → `waiters` + `waiter:{id}`; manager/owner → `admin` + `kitchen` + `waiters`; guest → `table:{sessionId}`.
- **Receive-only:** clients never emit; every action is a REST call.
- **Resync contract:** events are not replayed. On every (re)connect the web app refetches its queries over REST (`RealtimeProvider`); events only trigger refetches, and screens also poll every 60 s as a safety net.
- Known limits: a socket keeps its rooms until it reconnects, so a deactivated staff member or a closed guest session stops receiving only after the next reconnect (REST is cut off at once).

## Internationalization Model

- Locales: `en` (default, fallback), `rw`, `fr`. Locale in URL prefix; detection: saved choice → browser → `en`.
- Menu content (item names/descriptions) is stored per locale in the DB; missing translations fall back to `en`.
- UI message files have identical keys across all three locales.

## External Services

- LLM providers — **Groq** (primary, `groq-sdk`, default model `openai/gpt-oss-120b`) and **Anthropic Claude** (backup, `@anthropic-ai/sdk`, `claude-haiku-5-5` at effort `low`); decided 2026-12-04. Env: `LLM_PRIMARY`, `GROQ_API_KEY`, `GROQ_MODEL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_EFFORT`, `LLM_TIMEOUT_MS`. Both keys → primary with the other as per-request backup on any provider error (not on aborts); one key → that provider alone; none → assistant off. Adapters keep Claude's raw content blocks (thinking signatures) and replay them unchanged; histories are append-only.
- Payments — **Dodo Payments** (merchant of record; `dodopayments` SDK, only imported in `modules/payments/providers/`). Hosted checkout for a one-time "Pay What You Want" product in USD; bills converted at the fixed `DODO_EXCHANGE_RATE`. Env: `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`, `DODO_PAYMENTS_ENVIRONMENT` (test_mode default), `DODO_PRODUCT_ID`, `DODO_CHARGE_CURRENCY`, `DODO_EXCHANGE_RATE`, `PUBLIC_WEB_URL`. Missing any → online payment off, pay at the table. Caveat: Dodo's policy covers digital products only (see progress tracker). Cash, mobile money and card terminals are recorded by staff.
- Error tracking (Sentry) and uptime monitoring — [Monitoring tools to confirm].

## Dining Assistant

`packages/ai`, called by `apps/api/src/modules/ai`.

- `providers/` — `LlmProvider` + Groq/Anthropic adapters + fallback (only place provider SDKs are imported). `tools/` — `searchMenu`, `getItemDetails`, `getRecommendations`, `viewCart`, `addToCart`, `removeFromCart`, `requestWaiter`, over an injected `AssistantContext` (menu, pricing, cart, featured ids, `requestWaiter` callback). `prompts/` — versioned system prompts (`assistant.v1`). `agent/` — LangGraph `model ⇄ tools` loop (`runAssistantTurn`) with a model-call budget, plus the grounding check.
- No separate intent-router node: the model routes by choosing tools.
- Cart tools return proposals (`CartProposal` in `@resto/shared`); the guest app shows them as cards and changes its client-side cart only when the guest confirms.
- Each `AiConversation` stores the system prompt and prompt version it started with (frozen, so history replays stay valid); every `AiMessage` stores provider, model, tokens, tool calls/results and `flags` (`price_not_from_tools:N`, `fallback_reply`, `step_limit`).
- The assistant is on only when `features.aiAssistant` (restaurant config) && `AiConfig.enabled` && a provider is configured.

## Invariants

1. Business logic and DB access live only in `apps/api` and `apps/worker` — never in `apps/web`.
2. One codebase; restaurant differences come from `restaurants/<slug>/config.json` and feature flags, never from forks or `if (slug === …)` code.
3. The AI may only state menu items, prices and availability returned by its tools; cart changes it proposes require user confirmation.
4. Order status changes go through the `orders` service state machine only.
5. Payment webhooks are verified, stored by delivery id and applied once (status changes are compare-and-set; a success is never undone by a late failure); no card data is ever stored.
6. Prisma migrations are backward-compatible so instances can be upgraded one at a time.
7. No hardcoded user-facing text; brand colours only through tokens.
8. Unconfirmed facts stay bracketed placeholders until confirmed.
