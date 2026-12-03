# Progress Tracker

Update this file whenever the current phase, active feature, or implementation state changes.

## Current Phase

- **Phase 1 · Ordering MVP — started 2026-12-03.** Phase 0 foundations are in place (see Completed).

## Current Goal

- Build the Phase 1 backend slices (menu ✅ → tables/QR ✅ → orders ✅ → kitchen/service), then the realtime server, then the screens.

## Roadmap

| Phase | Work | Status | Needs decided / from restaurant |
| --- | --- | --- | --- |
| 0 · Foundations | pnpm + Turborepo monorepo, TS/ESLint/Prettier, Docker Compose (postgres, redis, api, web, worker), Prisma schema v1 + Demo Bistro seed, auth + roles, restaurant config loader, next-intl (en/rw/fr), theme tokens | Done | — |
| 1 · Ordering MVP | Admin: menu, modifiers, tables, QR generation · Customer: menu, cart, place order (pay at table), tracking · Kitchen queue · Waiter: tables, ready notifications, assistance requests · Socket.IO events | In progress — menu, tables, orders APIs done | — |
| 2 · AI assistant | LangGraph agent, menu/cart/handoff tools, AI config screen, conversation log + review, multilingual replies | — | LLM provider |
| 3 · Payments | `PaymentProvider` interface, first mobile-money adapter, webhook worker, pay-first vs pay-after, payments view + reconciliation | — | Payment gateway account |
| 4 · Ops & pilot | Provision/deploy/backup/restore scripts, monitoring + alerts, per-instance branding, pilot install in Kigali, staff training | — | Pilot restaurant, VPS, domain |
| 5 · Analytics & polish | Sales, top items, peak hours, AOV, AI conversion insights, printable QR stands, installs #2–3 | — | — |

Target timeline from `plan.md`: ~16 weeks for phases 0–5.

## Completed

- 2026-12-02 — Wrote `plan.md` (business model, interfaces, architecture, roadmap).
- 2026-12-02 — Created the `context/` files, `AGENTS.md` and `CLAUDE.md`.
- 2026-12-02 — Phase 0 scaffold (commit `7b2ae42`): monorepo, shared config, Docker Compose + Caddy, Prisma schema v1 + init migration, Demo Bistro seed, auth (JWT cookie, roles, rate-limited login), restaurant config loader, next-intl en/rw/fr, staff shell + login screen, worker skeleton. Git initialised.
- 2026-12-03 — **Phase 1 · menu module (API).** `packages/shared/src/schemas/menu.ts` (DTOs, inputs, availability payload); `apps/api/src/modules/menu/` (repository, service, router); `RealtimePublisher` interface with `noopPublisher` in `server.ts`; new error code `CONFLICT`. Public customer menu, manage view, CRUD for categories/items/modifier groups/modifiers, availability toggles for kitchen (emit `menu.availability_changed`), price changes audited.
  - Verified: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test` (api 127, shared 16) pass. Router/service tested with an in-memory repository (RBAC for every route × role). Prisma repository checked by hand against the seeded DB: create/update/link order, clearing `description`, audit row, 409 on non-empty category, deletes.
  - Not verified: realtime delivery (no Socket.IO server yet); no automated test runs the Prisma repository against Postgres.
- 2026-12-03 — **Phase 1 · tables module (API).** `packages/shared/src/schemas/tables.ts`; `apps/api/src/modules/tables/` (repository, service, router); guest tokens (`issueGuestToken` / `verifyGuestToken`) and `findActiveStaff` on the auth service; `requireGuestSession` middleware (`req.guest`) ready for the orders module. Staff list (no QR tokens) vs manage list, table CRUD with unique labels and active-waiter-only assignment, audited QR rotation, delete refused once a table has history, close session; public QR lookup + join session (rate-limited, 60/min/IP).
  - Verified: typecheck, lint, build, tests (api 179) pass; RBAC for every route × role; guest/staff token separation; session cut-off on close and on deactivation. By hand on the seeded DB: 20 concurrent joins on one table → 1 open session; create/assign/rotate (audit row)/delete; kitchen user rejected as waiter; 409 deleting a table with history.
  - Not verified: no DB-backed automated test of the row lock.
- 2026-12-03 — **Phase 1 · orders module (API).** Migration `20261203100000_order_client_request_id` (additive: nullable unique `orders.clientRequestId`). `packages/shared`: `pricing.ts` (`calculateOrderTotals`), `schemas/orders.ts` (order DTO, place/status/list inputs, event payloads), `UNFINISHED_ORDER_STATUSES`, error code `ITEM_UNAVAILABLE`. `apps/api/src/modules/orders/` (state machine, repository, service, router); minimal read-only `restaurant` module (pricing settings, no routes yet). Close-session now refuses while orders are unfinished.
  - Verified: typecheck, lint, build, tests (api 271, shared 21) pass, incl. the full transition × actor matrix, menu validation (option min/max, sold-out, hidden, unknown), snapshots, idempotency, events/rooms, guest isolation, compare-and-set. By hand on the seeded DB with 18% exclusive tax + 10% service charge: totals 21 500 → 27 520; 10 concurrent submits with one `clientRequestId` → 1 order; concurrent accepts → 200 + 409; full lifecycle with timestamps and line statuses; close-session 409 → 204 after completion.
  - Known: order numbers can have gaps (a losing duplicate insert consumes a sequence value). Harmless, noted for kitchen-ticket expectations.

## In Progress

- None.

## Next Up

- Phase 1, next unit: **Socket.IO server (realtime)**: replace `noopPublisher`; staff sockets authenticated by the session cookie and joined to `kitchen` / `waiters` / `waiter:{id}` / `admin` by role; guest sockets by the guest cookie joined to `table:{sessionId}`; resync-on-reconnect contract. Without it no screen can show live orders, so it comes before the screens.
- Then: service module (assistance requests: call waiter / bill / help), kitchen module (queue view, per-line/station status if needed) (state machine + tests), kitchen/service modules, Socket.IO server replacing `noopPublisher`, then the admin menu screen and the customer menu screen.

## Open Questions

### 🚫 Launch blockers

- **Placeholders** — not yet confirmed:
  - **Business:** product tagline `[Tagline to confirm]`; company/brand name behind RestaurantOS AI; whether `amanahsolution.com` (mentioned in the brief) is our company domain.
  - **Integrations:** `[Payment gateway to confirm]` (MTN MoMo / Airtel Money via which aggregator?), `[LLM provider to confirm]`, `[Monitoring tools to confirm]`.
  - **Pricing:** installation fee and monthly fee amounts — not decided.
- **Pilot restaurant** — none identified yet; needed for Phase 4.
- **Legal** — privacy notice for guests (phone numbers, chat logs) and service agreement for restaurants; Rwanda data-protection requirements to check.

### Design & content to confirm

- Base theme in `ui-context.md` is a proposal — approve or replace.
- RW and FR translations will be drafts — who reviews them?
- Allergen data: which allergens list do restaurants use?

### Decisions pending

- **LLM:** OpenAI vs Groq (cost, latency, Kinyarwanda quality).
- **Payments:** pay-first or pay-after as the default mode.
- **Hosting:** VPS provider, how many restaurants per VPS, domain pattern (`<slug>.ourdomain` vs restaurant's own domain).
- **Defaults chosen during setup** (override if needed): pnpm + Turborepo, Tailwind v4, next-intl, TanStack Query, Vitest + Playwright, Caddy, Sentry, cuid ids, money as integer.
- **Guest identity:** anonymous table sessions only, or optional phone number?
- **Public menu endpoint:** `GET /api/v1/menu` is public (no QR token) so the guest app and AI can read it. Change it to require a valid QR token if menus should not be readable without being at a table.
- **Deleting menu items:** currently a hard delete (past orders keep snapshots). Alternative: soft-delete via `visible: false` only.
- **Tax base:** service charge is currently not taxed (tax on the subtotal only). Confirm with the pilot restaurant / an accountant how Rwanda VAT applies to service charges.
- **Who completes an order in pay-at-table:** currently the waiter marks `SERVED → COMPLETED` after taking payment. Confirm this matches how restaurants work, or whether payment recording should complete it (Phase 3).
- **Guest cancellation:** guests can cancel until the kitchen accepts. Confirm restaurants want that.
- **Guest rate limit:** 60 requests/min per IP on the public QR endpoints. Guests on a shared restaurant Wi-Fi share one public IP; raise it if a busy pilot hits it.
- **Closing sessions:** who closes a session in practice — waiter after payment, or automatically when every order is paid/completed? Currently manual (waiter/manager/owner).
- **Integration tests against Postgres:** add a DB-backed test job (e.g. a throwaway database in CI) for repositories?

## Architecture Decisions

- 2026-12-02: Custom-installed product — one codebase, dedicated Docker instance + database per restaurant (from `plan.md`).
- 2026-12-02: Modular monolith — Next.js + Express + Prisma/PostgreSQL + Socket.IO + Redis/BullMQ + LangGraph (from `plan.md`).
- 2026-12-02: Next.js is UI-only; all business logic in the Express API (default).
- 2026-12-02: Languages EN (default), RW, FR (user decision).
- 2026-12-02: No design file — neutral base theme with per-restaurant brand token overrides (user decision).
- 2026-12-02: Unconfirmed facts are bracketed placeholders.

## Session Notes

- Planned commands (once scaffolded): `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:migrate`, `pnpm db:seed`, `docker compose up`.
- Git initialised; `main` has the Phase 0 scaffold commit.
- Local DB: `pnpm infra:up` (Postgres on 5442, Redis on 6390), then `pnpm db:deploy && pnpm db:seed`. Demo staff: `<role>@demo-bistro.test` / `SEED_STAFF_PASSWORD`.
