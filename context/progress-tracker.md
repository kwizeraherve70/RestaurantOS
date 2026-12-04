# Progress Tracker

Update this file whenever the current phase, active feature, or implementation state changes.

## Current Phase

- **Phase 1 · Ordering MVP — merged to `main` 2026-12-04** (PR #1, CI green). Still open before the pilot: translation review and real-device testing (see Next Up). Phase 0 foundations are in place (see Completed).

## Current Goal

- Phase 2 (AI assistant): Groq primary + Claude Haiku 5.5 backup. Building unit by unit; Phase 1 translation review and device testing run alongside.

## Roadmap

| Phase | Work | Status | Needs decided / from restaurant |
| --- | --- | --- | --- |
| 0 · Foundations | pnpm + Turborepo monorepo, TS/ESLint/Prettier, Docker Compose (postgres, redis, api, web, worker), Prisma schema v1 + Demo Bistro seed, auth + roles, restaurant config loader, next-intl (en/rw/fr), theme tokens | Done | — |
| 1 · Ordering MVP | Admin: menu, modifiers, tables, QR generation · Customer: menu, cart, place order (pay at table), tracking · Kitchen queue · Waiter: tables, ready notifications, assistance requests · Socket.IO events | Done (merged PR #1) — translation review + device testing open | — |
| 2 · AI assistant | LangGraph agent, menu/cart/handoff tools, AI config screen, conversation log + review, multilingual replies | In progress — provider layer done | API keys in `.env` |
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

- 2026-12-04 — **Phase 1 · realtime server.** `apps/api/src/realtime/socket-server.ts` (Socket.IO at `/socket.io`, cookie auth for staff and guests, rooms by role, receive-only); `server.ts` wires it as the `RealtimePublisher`. New event `assistance.acknowledged`. Next.js dev rewrite for `/socket.io`. Dependencies added: `socket.io` (api), `socket.io-client` (web; dev in api for tests), `qrcode` + `@types/qrcode` (web).
  - Verified: 8 socket tests with real connections (auth refusals incl. closed guest session, room routing, staff-wins-over-guest cookie, broadcast). By hand through the Next.js proxy: websocket and polling→websocket upgrade both work.
- 2026-12-04 — **Phase 1 · service module (API)** — assistance requests. `packages/shared/src/schemas/service.ts`; `apps/api/src/modules/service/`. Guests raise CALL_WAITER / BILL / HELP (one active request per type per session; repeats return the existing one), waiters acknowledge/resolve with compare-and-set; requests of closed sessions drop off the waiter list.
  - Also: `GET /restaurant` (public info + pricing, so the cart shows the same totals the API charges) and `GET /staff?role=` (waiter picker).
  - Verified: tests (api 308 total) incl. RBAC per route × role, dedupe, rate limit, routing to the assigned waiter vs all waiters, 409s.
  - Known: two guests tapping "call waiter" at the same instant can create two requests (no DB constraint); harmless.
- 2026-12-04 — **Phase 1 · screens.** Kitchen module decided against for now: the kitchen screen uses the orders API (architecture-context updated).
  - Guest (`/t/[qrToken]`, `/cart`, `/orders`): joins the session on load, menu with category bar, item sheet with option rules, cart in sessionStorage with an idempotency key kept across retries, totals via `calculateOrderTotals`, sold-out lines flagged, live order progress, cancel while `PLACED`, call waiter / bill / help sheet, "session ended → start again".
  - Kitchen (`/kitchen`, `/kitchen/availability`): New · Preparing · Ready columns, oldest first, age timer + late flag (15 min), accept / start / ready / reject-with-reason, new-ticket flash + optional sound; sold-out switches for items and options.
  - Waiter (`/waiter`): Requests · Orders · Tables tabs with counts, "my tables only", serve / complete, acknowledge / resolve, close table (shows unfinished count on 409), ready + request alerts (banner, sound, vibration).
  - Admin (`/admin`, `/admin/menu`, `/admin/tables`): overview counts; categories, dishes (EN/RW/FR text, price, station, tags, allergens, photo link, option groups, visibility), option groups and options; tables with zone/seats/waiter/active, QR code view + PNG download, new code, delete.
  - Shared web pieces: `lib/socket.ts`, `RealtimeProvider` (refetch on every connect), `ConnectionIndicator`, UI primitives (see ui-context).
  - Verified: web typecheck, lint, build; web tests 20 (cart store, cart resolution, kitchen columns, money units, i18n keys/placeholders in all locales). Scripted run against the seeded DB through the Next.js proxy: place → accept → prepare → ready (waiter `order.ready`) → bill request → ack/resolve → served → completed → close (guest REST 401, guest socket refused). Headless Chrome walkthrough: guest at 375 px, kitchen at 1920 px, waiter at 375/1280 px, admin at 1280/375 px; a guest order appeared on the kitchen screen without reload and the guest's badge turned "Accepted" ~0.3 s after the kitchen tapped Accept; bill request appeared live on the waiter screen; guest menu and kitchen checked in RW and FR with no missing-message warnings. Fixed from screenshots: switch track layout, doubled required asterisk, QR link font.
  - Not verified: real phones/tablets; sound and vibration (headless).
- 2026-12-04 — **Phase 1 · Playwright e2e** (`apps/web/e2e/order-flow.spec.ts`, `pnpm e2e`). Kitchen, waiter and guest in separate browsers: guest scans a free table's QR and orders → ticket appears on the kitchen board live → Accept / Start / Ready, guest's badge follows each step → waiter gets the ready alert, Mark served (ticket leaves the board) → Paid & done → guest asks for the bill, waiter On my way / Done, guest sees "On the way". No reloads; `afterAll` finishes or cancels the table's orders and closes it.
  - Fixed: guest order heading read "Order #1615:53" (no space before the time) — wrong for screen readers too.
  - Verified: passes against the dev servers in ~21 s; DB left with no unfinished orders or open sessions.
- 2026-12-04 — **CI** (`.github/workflows/ci.yml`, on PRs and pushes to main). Job `checks`: format check, lint, typecheck, test, build. Job `e2e`: Postgres 16 + Redis 7 services on the dev ports, `db:deploy` + `db:seed`, Playwright Chromium, `pnpm e2e` (Playwright starts `pnpm dev`); report + traces uploaded on failure. Throwaway env values in the workflow; no secrets needed.
  - Prettier-formatted 7 files that failed `format:check` (formatting only, separate commit).
  - Verified locally: every `checks` step; `CI=true pnpm e2e` from a cold start (Playwright started `pnpm dev`) passed in ~39 s.
  - First GitHub run (PR #1) failed: turbo's strict env mode hid `DATABASE_URL` etc. from `prisma generate` and the dev servers (locally the apps read `.env`, masking it), and workflow-wide `NODE_ENV=development` breaks `next build`. Fixed with `globalPassThroughEnv` in turbo.json and `NODE_ENV` scoped to the e2e job; re-verified locally with `.env` removed (checks + e2e pass). Also: Playwright now stops `pnpm dev` with SIGINT — a hard kill left turbo's api/web/worker running on :3000/:4000.

- 2026-12-04 — **Docker check** (`docker compose up`, http://localhost:8080). All three images build, the API migrates + seeds on start, and the Playwright e2e passes against the stack through Caddy (`E2E_BASE_URL=http://localhost:8080`); the kitchen screen holds a real WebSocket via Caddy.
  - Fixed: image build failed — `prisma generate` needs `DATABASE_URL` (placeholder for that build step only).
  - Fixed: Caddy matched `/socket.io/*` but the socket path is `/socket.io` (no trailing slash), so live traffic went via Next.js's rewrite by accident; now matched directly to the API (checked with the web container stopped).
  - Fixed: the API entrypoint ran `pnpm`, which corepack downloaded on every fresh container start (~2 min, needs internet); it now calls the Prisma CLI directly — healthy in ~16 s.
  - Known, not fixed: api/worker images are ~1.8 GB (whole workspace incl. dev deps; a `pnpm deploy --prod` stage would shrink them — Phase 4 provisioning); no favicon yet (404).
- 2026-12-04 — **Phase 2 · LLM provider layer** (`packages/ai`). Decision: Groq primary, Anthropic Claude Haiku 5.5 backup (user). Provider-neutral `LlmProvider` (messages, tool calls, stop reasons incl. `refusal`, usage); Groq adapter (`groq-sdk` 1.6.0, OpenAI-style tools; malformed tool JSON → provider error); Anthropic adapter (`@anthropic-ai/sdk` 1.16.0; adaptive thinking left on, `effort` low, no sampling params, prompt caching, raw blocks replayed unchanged for the same model, tool results of a turn grouped, tool ids sanitised); fallback provider (per request, provider errors only); `createLlmProvider` (both → chain, one → alone, none → `null`). API env + `llmSettingsFromEnv`; `.env.example`, turbo pass-through, compose, Dockerfile manifest copy. `pnpm --filter @resto/ai smoke` makes one live call per configured provider.
  - Verified: typecheck, lint, build, format; tests ai 13 (message conversion both ways, replay rules, request params, refusal, error mapping incl. aborts, fallback paths, factory), api 311 (+3 env mapping).
  - Not verified: live calls — no keys in `.env` yet (run the smoke command once they are). Docker image not rebuilt.

## In Progress

- None.

## Next Up

- **Phase 1 sign-off:**
  - Native-speaker review of the RW and FR drafts (all new strings are drafts).
  - Try the screens on a real phone and the kitchen tablet; confirm sound/vibration.
- **Phase 2 next units:** (1) agent: menu/cart/handoff tools over injected services (zod in/out, grounding tests) + LangGraph graph + versioned prompts; (2) `ai` API module: chat endpoint, conversation logging, `AiConfig`, per-session message limit, rate limit, AI_HANDOFF requests; (3) guest chat UI with confirm-before-adding cart proposals; (4) admin AI config + conversation review screens.
- Put `GROQ_API_KEY` and `ANTHROPIC_API_KEY` in `.env`, then run `pnpm --filter @resto/ai smoke`.

## Open Questions

### 🚫 Launch blockers

- **Placeholders** — not yet confirmed:
  - **Business:** product tagline `[Tagline to confirm]`; company/brand name behind RestaurantOS AI; whether `amanahsolution.com` (mentioned in the brief) is our company domain.
  - **Integrations:** `[Payment gateway to confirm]` (MTN MoMo / Airtel Money via which aggregator?), `[Monitoring tools to confirm]`.
  - **Pricing:** installation fee and monthly fee amounts — not decided.
- **Pilot restaurant** — none identified yet; needed for Phase 4.
- **Legal** — privacy notice for guests (phone numbers, chat logs) and service agreement for restaurants; Rwanda data-protection requirements to check.

### Design & content to confirm

- Base theme in `ui-context.md` is a proposal — approve or replace.
- RW and FR translations will be drafts — who reviews them?
- Allergen data: which allergens list do restaurants use?

### Decisions pending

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
- **Late threshold:** kitchen tickets are flagged late after 15 minutes. Confirm per restaurant (could become config).
- **Rejoining after close:** opening the table link again after staff closed the session starts a new session (anyone with the printed code can order). Rotating the QR code is the mitigation. Acceptable?
- **Confirmations:** cancel/close/delete use the browser's confirm box for now; fine for the pilot?
- **Managers cancelling later orders:** the state machine lets managers cancel PREPARING/READY/SERVED orders, but no screen offers it yet (kitchen screen only rejects PLACED/ACCEPTED). Add to an admin orders view?
- **Integration tests against Postgres:** add a DB-backed test job (e.g. a throwaway database in CI) for repositories?

## Architecture Decisions

- 2026-12-02: Custom-installed product — one codebase, dedicated Docker instance + database per restaurant (from `plan.md`).
- 2026-12-02: Modular monolith — Next.js + Express + Prisma/PostgreSQL + Socket.IO + Redis/BullMQ + LangGraph (from `plan.md`).
- 2026-12-02: Next.js is UI-only; all business logic in the Express API (default).
- 2026-12-02: Languages EN (default), RW, FR (user decision).
- 2026-12-02: No design file — neutral base theme with per-restaurant brand token overrides (user decision).
- 2026-12-02: Unconfirmed facts are bracketed placeholders.
- 2026-12-04: Sockets are receive-only and authenticated by the REST cookies; REST stays the source of truth (refetch on every connect, no event replay).
- 2026-12-04: LLM — Groq primary, Claude Haiku 5.5 (effort low) as per-request backup; provider SDKs only inside `packages/ai/src/providers/`.
- 2026-12-04: No separate `kitchen` API module in Phase 1 — the kitchen screen uses the `orders` and `menu` APIs.

## Session Notes

- Planned commands (once scaffolded): `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:migrate`, `pnpm db:seed`, `docker compose up`.
- Git initialised; `main` has the Phase 0 scaffold commit.
- Local DB: `pnpm infra:up` (Postgres on 5442, Redis on 6390), then `pnpm db:deploy && pnpm db:seed`. Demo staff: `<role>@demo-bistro.test` / `SEED_STAFF_PASSWORD`.
