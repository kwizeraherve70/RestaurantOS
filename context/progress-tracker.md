# Progress Tracker

Update this file whenever the current phase, active feature, or implementation state changes.

## Current Phase

- **Between Phase 3 and Phase 4 — missing admin screens** (staff, order history, settings) built on `main`, not committed yet. Phases 1–3 are merged (PRs #1–#3); their translation review, device testing, live LLM check and real Dodo test checkout are still open (see Next Up).

## Current Goal

- Make the admin dashboard complete enough to hand to an owner before Phase 4 (user request 2026-12-05): staff management, order history, restaurant settings. Analytics stays in Phase 5. ⚠️ Dodo's merchant policy excludes physical goods and in-person services — the live account may be refused (see Open Questions).

## Roadmap

| Phase | Work | Status | Needs decided / from restaurant |
| --- | --- | --- | --- |
| 0 · Foundations | pnpm + Turborepo monorepo, TS/ESLint/Prettier, Docker Compose (postgres, redis, api, web, worker), Prisma schema v1 + Demo Bistro seed, auth + roles, restaurant config loader, next-intl (en/rw/fr), theme tokens | Done | — |
| 1 · Ordering MVP | Admin: menu, modifiers, tables, QR generation · Customer: menu, cart, place order (pay at table), tracking · Kitchen queue · Waiter: tables, ready notifications, assistance requests · Socket.IO events | Done (merged PR #1) — translation review + device testing open | — |
| 2 · AI assistant | LangGraph agent, menu/cart/handoff tools, AI config screen, conversation log + review, multilingual replies | Done (merged PR #2) — live LLM check + RW/FR review open | API keys in `.env` |
| 3 · Payments | Gateway interface + Dodo Payments adapter, signed webhooks, pay-first vs pay-after, staff-recorded cash/MoMo/card, payments view + reconciliation, refunds | Done (merged PR #3) — real Dodo test checkout open | Dodo account (test + live), exchange rate |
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
- 2026-12-04 — **Phase 2 · Dining assistant agent** (`packages/ai`). Tools over injected data: `searchMenu` (text/tags/allergen exclusion/max price, accent-insensitive across locales, sold-out list), `getItemDetails`, `getRecommendations` (featured first), `viewCart` (shared totals), `addToCart`/`removeFromCart` (return *proposals* the guest confirms — the agent never changes the cart), `requestWaiter` (once per turn). zod inputs, JSON Schema for providers. Versioned prompt `assistant.v1` (persona/tone/languages/upsell rules/forbidden topics; reply in the guest's language; never invent prices or dishes) with EN/RW/FR fallback replies. LangGraph `model ⇄ tools` loop with a model-call budget (default 5); pending calls at the budget get error results + fallback reply. Grounding check flags reply prices no tool returned (`price_not_from_tools:N`). Menu index / `localize` / `selectionProblem` moved to `@resto/shared` for reuse.
  - Decision: no separate intent-router node — the model routes by choosing tools.
  - Verified: 31 more ai tests (tool search/filters/proposals/handoff, turn loop incl. budget, refusal, grounding flags).
- 2026-12-04 — **Phase 2 · `ai` API module** (`/api/v1/ai`). Guest: `GET/POST /guest/chat` (guest cookie; POST 20/min/IP; per-session message limit from `AiConfig.maxMessagesPerSession`, default 30 → 429 `AI_LIMIT_REACHED`; one turn at a time per session → 409 `AI_BUSY`; off/no provider/failed turn → 503 `AI_UNAVAILABLE`, nothing stored). Each conversation freezes its system prompt + prompt version; every message row logs provider, model, tokens, tool calls, flags. `requestWaiter` raises a deduplicated `AI_HANDOFF` assistance request to the assigned waiter (waiter screen shows the reason). Manager/owner: `GET/PUT /config` (featured dishes validated), `GET /conversations` (cursor paging, flagged/handoff counts), `GET /conversations/:id`. Migration `ai_assistant_logging` (additive). AI is on only when restaurant `features.aiAssistant` && `AiConfig.enabled` && a provider key is set.
  - Verified: api 332 tests (+21 ai); Prisma repository checked by hand against the local DB.
- 2026-12-04 — **Phase 2 · Guest chat + admin AI screens** (`apps/web`). Guest: "Ask" button in the bottom bar (only when AI is on) opens a chat sheet — suggestion chips, pending "Thinking…", aria-live log, remaining-message hint, handoff notice, mapped errors (limit/busy/rate-limited/session ended); cart proposals render as cards the guest confirms ("Add to order" / "Remove"), re-checked against the live menu and cart, applied once per session. Admin: `/admin/ai` (on/off, provider status, persona, tone, languages, upsell rules, featured dishes ≤20, forbidden topics, message limit) and `/admin/ai/conversations` (+ detail: every message, tool call and result, flags, tokens, prompt version). Nav + overview links. Strings in EN/RW/FR (RW/FR drafts).
  - Verified: typecheck, lint, format, web tests 24 (+proposal state/apply), production build.
  - Not verified: live LLM replies (no keys), browser walk-through of the new screens, real phones; no e2e for chat yet (needs a fake provider in the e2e stack).

- 2026-12-04 — **Phase 3 · Payments** (`apps/api/src/modules/payments`, `apps/web/src/features/payments`). Decision: Dodo Payments (user, after being told Dodo's policy excludes physical goods / in-person services and has no MTN/Airtel mobile money in Rwanda — cards, Apple Pay, Google Pay only).
  - Gateway: `PaymentGateway` interface (`providers/types.ts`); Dodo adapter (`dodopayments` 2.63.1) opens a checkout session per payment for a one-time "Pay What You Want" product, amount converted from the restaurant currency at a fixed rate (`DODO_EXCHANGE_RATE`, RWF per USD; half-up to cents); our payment id in metadata; SDK retries off (no idempotency key on checkout). Webhooks verified with Standard Webhooks (`webhook-id/-timestamp/-signature`), raw body (router mounted before the JSON parser), stored in `payment_webhook_events` and applied once. Status check via checkout session → payment (used when the guest returns, and by managers). Full refunds.
  - API: guest `POST /payments/guest/checkout` (reuses an open checkout for 20 min) and `GET /payments/guest/:id`; waiters record CASH / MOBILE_MONEY / CARD (≤ amount due, audited); managers list + per-method totals, reconciliation, sync, void (manual), refund (online, claimed once). `Order.amountPaid` kept in step in the same transaction; a pay-first order goes `PENDING_PAYMENT → PLACED` (system) once fully paid, by any method. A later success wins over a declined attempt; a late failure never undoes a success. Guests cannot cancel an order with money on it. `payment.updated` events → admin, waiter room, table. Additive migration `payments`. Effective online payments = `features.onlinePayments` && gateway fully configured (demo config now has the feature on; without keys nothing changes).
  - UI: guest order card shows paid / left to pay and "Pay … online" (with a note that the card may be charged in USD); return notice after Dodo sends the guest back (polls 2 min). Waiter order cards show amount due + "Record payment" dialog. `/admin/payments`: totals per method, "Needs attention" (paid-but-cancelled, overpaid, completed unpaid, checkout pending > 30 min, refund pending), payments table with check status / void / refund (reason required). Strings EN/RW/FR (RW/FR drafts).
  - Verified: api 369 tests (+37: service flows with a fake gateway, real-SDK adapter tests with stubbed HTTP and real Standard Webhooks signatures, currency conversion, env setup); web 24; typecheck, lint, format, production build. Prisma repository checked against the local DB (CAS updates, amountPaid, totals, reconciliation SQL, webhook dedupe). Live stack with a local webhook secret: signed `payment.succeeded` through the Next.js proxy → 200 and order settled; replay ignored; tampered body → 401. Screens checked in Chrome at 375 and 1280 px (EN/RW/FR guest, waiter dialog, admin page; fixed a page overflow and a paid-order cancel button found there).
  - Not verified: any call to Dodo itself (no account/keys) — checkout creation, real webhook payloads, refunds, and whether RWF-priced bills charge correctly in USD; real devices.

- 2026-12-05 — **Admin screens: staff, orders, settings.** Migration `20261205100000_staff_password_changed_at` (additive: nullable `users.passwordChangedAt`).
  - **Staff** (`/admin/staff`, `auth` module: `staff.repository/service`, routes on `/staff`): list every account; add (first password set by the manager, ≥10 chars); edit name/email/phone/role; deactivate/reactivate; reset password. Rules: owners manage everyone, managers only kitchen/waiter accounts and roles (`manageableRoles` in `@resto/shared`); nobody changes their own role or deactivates themselves (so an active owner always remains); a reset signs the person out everywhere (sessions issued before `passwordChangedAt` are rejected); a waiter who is deactivated or given another role is taken off their tables first (`tablesService.releaseWaiter`). Audited: `staff.created`, `staff.updated` (changed fields only), `staff.password_reset` (never the password).
  - **Orders** (`/admin/orders`, `GET /orders/history`): newest first, cursor paging (50 per page, "Show more"), filters period / status / table, or an order number across all time; detail dialog with lines, totals, timeline, cancel reason, payments, and cancel-with-reason for unfinished orders (warns when the order has payments). Live refresh on order and payment events.
  - **Settings** (`/admin/settings`, `GET/PUT /restaurant/settings`): tax %, service charge % (0–50 %), prices include tax, opening hours per weekday (up to 3 intervals; close before open = past midnight); audited `restaurant.settings_updated`. Name, currency, time zone, languages, payment mode, feature flags and brand colour come from the config file and are shown read-only.
  - Verified: typecheck, lint, build, tests (api 424 = +55: RBAC per route × role, manager limits, self-protection, session cut-off after reset and deactivation, table release, duplicate email, audit contents, history paging/filters, settings validation and audit; web 31 = +7). By hand against Postgres through the Next.js proxy: create (201) / duplicate (409) / manager creating a manager (403) / new account signs in / reset → old session 401, new password 200 / deactivate → session 401 and its table unassigned / owner self-deactivate 403; audit rows checked in `audit_logs`; settings update with an overnight interval and a 400 on 90 % tax; kitchen gets 403 on settings and history; history cursor paging, status and number filters. Screens checked at 375 and 1280 px in EN/RW/FR: no horizontal overflow, no missing keys (fixed during the check: staff emails broke mid-word and row buttons wrapped).
  - Not verified: the Playwright e2e (unchanged flow; skipped to stay under the login rate limit after manual checks); real devices. Local test data left behind: deactivated account `livecheck@demo-bistro.test`, opening hours on Demo Bistro, and orders #25–28 from Phase 3 checks.

## In Progress

- None.

## Next Up

- **Phase 1 sign-off:**
  - Native-speaker review of the RW and FR drafts (all new strings are drafts).
  - Try the screens on a real phone and the kitchen tablet; confirm sound/vibration.
- **Phase 2 sign-off:**
  - Put `GROQ_API_KEY` and `ANTHROPIC_API_KEY` in `.env`, run `pnpm --filter @resto/ai smoke`, then try the chat on the demo table in EN/RW/FR and review the logs at `/admin/ai/conversations`.
  - Native review of RW/FR chat strings, admin AI strings and the prompt's fallback replies.
  - Optional: chat e2e with a fake provider.
- **Phase 3 sign-off:**
  - Create a Dodo Payments account (test mode): a one-time product with Pay What You Want on (USD), a webhook endpoint at `<PUBLIC_WEB_URL>/api/v1/payments/webhooks/dodo` subscribed to payment and refund events; put `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`, `DODO_PRODUCT_ID`, `DODO_EXCHANGE_RATE`, `PUBLIC_WEB_URL` in `.env`.
  - Pay a test order with card 4242 4242 4242 4242, then a declined card (4000 0000 0000 0002); refund one from `/admin/payments`.
  - Ask Dodo whether a restaurant (in-person meals) can use a live account before relying on it.
  - Native review of RW/FR payment strings.
- **Admin screens sign-off:** native review of the RW/FR staff, orders and settings strings; try them on a phone; commit, push and open a PR when asked.
- **Phase 4** (ops & pilot) once a pilot restaurant, a VPS and a domain are available.

## Open Questions

### 🚫 Launch blockers

- **Placeholders** — not yet confirmed:
  - **Business:** product tagline `[Tagline to confirm]`; company/brand name behind RestaurantOS AI; whether `amanahsolution.com` (mentioned in the brief) is our company domain.
  - **Integrations:** online payments use Dodo Payments (decided) — but **Dodo's merchant policy excludes physical goods and in-person services**, so a live account for restaurant meals may be refused; and it offers no MTN MoMo / Airtel Money in Rwanda (cards and wallets only, charged in USD). If Dodo refuses, the `PaymentGateway` interface takes another adapter (e.g. a mobile-money aggregator). `[Monitoring tools to confirm]`.
  - **Pricing:** installation fee and monthly fee amounts — not decided.
- **Pilot restaurant** — none identified yet; needed for Phase 4.
- **Legal** — privacy notice for guests (phone numbers, chat logs) and service agreement for restaurants; Rwanda data-protection requirements to check.

### Design & content to confirm

- Base theme in `ui-context.md` is a proposal — approve or replace.
- RW and FR translations will be drafts — who reviews them?
- Allergen data: which allergens list do restaurants use?

### Decisions pending

- **Payments:** pay-first or pay-after as the default mode.
- **Exchange rate:** Dodo charges in USD at the fixed `DODO_EXCHANGE_RATE`; who sets it and how often? (Dodo may also add tax on top as merchant of record.)
- **Completing unpaid orders:** waiters can still mark an order COMPLETED without a recorded payment; it is flagged in "Needs attention" instead of blocked. Block it?
- **Partial / split bills:** payments are per order; paying one bill for several orders of a table is not built yet.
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
- **Opening hours:** stored and shown to staff only. Should guests see them, and should ordering be blocked outside opening hours?
- **Staff passwords:** managers set first and reset passwords and hand them over in person; there is no "change my own password" screen or email reset. Enough for the pilot?
- **Editable branding / payment mode:** kept in the config file (invariant 2) and read-only in `/admin/settings`. Move any of them into the admin screen?
- **AI limits:** 30 guest messages per session (configurable per restaurant) and 20 chat messages/min per IP. Confirm once real usage and LLM costs are known.
- **Chat logs retention:** conversations are kept indefinitely; decide a retention period (privacy notice).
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
- 2026-12-04: Payments — Dodo Payments for online (user decision, risk noted); webhooks are verified and applied inline in the API (Dodo retries up to 8 times; events stored for dedupe) instead of a BullMQ worker, so realtime events go out from the process that owns Socket.IO. `Order.amountPaid` is denormalised and recomputed in each payment transaction.
- 2026-12-04: AI agent proposes cart changes; the guest confirms them in the UI (cart stays client-side). No separate intent-router node.
- 2026-12-04: No separate `kitchen` API module in Phase 1 — the kitchen screen uses the `orders` and `menu` APIs.

## Session Notes

- Planned commands (once scaffolded): `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:migrate`, `pnpm db:seed`, `docker compose up`.
- Git initialised; `main` has the Phase 0 scaffold commit.
- Local DB: `pnpm infra:up` (Postgres on 5442, Redis on 6390), then `pnpm db:deploy && pnpm db:seed`. Demo staff: `<role>@demo-bistro.test` / `SEED_STAFF_PASSWORD`.
