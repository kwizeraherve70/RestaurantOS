# RestaurantOS AI — Build & Business Plan

> One core codebase, many dedicated restaurant installations.
> Each restaurant gets its own branded AI ordering system, configured to its menu, prices, tables, payment methods, kitchen workflow and business rules.

---

## 1. Vision & Business Model

**What we are:** a technology provider that **sells, installs and maintains** intelligent restaurant systems. We are not starting as a self-service SaaS.

**What we offer each restaurant (e.g. a restaurant in Kigali):**

1. Digitize the full food & drinks menu
2. Create a branded QR ordering experience
3. Install QR codes on every dining table
4. Configure the AI dining assistant
5. Connect customer orders to the kitchen
6. Integrate supported local payment methods
7. Train restaurant staff
8. Provide ongoing technical support

**Revenue:**

| Stream | Description |
|---|---|
| Installation fee | One-time: menu digitization, branding, QR printing/installation, configuration, training |
| Recurring fee | Monthly software + maintenance + hosting + support |
| Optional add-ons | Extra QR stands, menu photography, custom features, extra AI usage |

**Why custom-installed first:** faster path to revenue, close feedback from real restaurants, and lets us learn what to standardize before building self-service onboarding.

---

## 2. Product: The Four Interfaces

### 2.1 Customer AI Menu (mobile web, opened via table QR)
- Restaurant-branded menu (logo, colors, fonts)
- Table is auto-detected from the QR code
- Browse categories, items, photos, prices, dietary tags
- AI dining assistant: recommendations, answers about ingredients/allergens, conversational ordering
- Cart, notes/modifiers, checkout
- Payment (mobile money / card / pay-at-table / cash)
- Live order tracking (received → preparing → ready → served)
- "Call waiter" / request assistance button

### 2.2 Kitchen Dashboard (tablet/screen in kitchen)
- Real-time incoming orders
- Preparation queue (by station if needed: grill, bar, cold)
- Order priorities and time-since-order indicators
- Status updates: accepted → preparing → ready
- "Ready to serve" notification pushed to waiters

### 2.3 Restaurant Admin Dashboard (owner/manager)
- Menu & price management (categories, items, modifiers, availability toggles)
- Tables & QR code management (generate/print QR per table)
- Employee management & roles
- Orders and payments history
- AI assistant configuration (tone, upsell rules, recommended items, restricted topics)
- Business analytics (sales, top items, peak hours, average order value)
- Restaurant settings (branding, hours, taxes/service charge, payment methods)

### 2.4 Waiter Dashboard (phone)
- Assigned tables view
- Assistance requests from customers (real-time)
- Track orders for their tables
- Update serving status (served, cleared)
- Handle cases needing a human (AI handoff, payment issues, complaints)

---

## 3. Architecture

### 3.1 Deployment model: single codebase, dedicated instances

```
                 RestaurantOS AI — Core Codebase
          (app, APIs, AI agents, integrations — one repo)
                              │
          ┌───────────────────┼───────────────────┐
          ▼                   ▼                   ▼
   Restaurant A          Restaurant B         Restaurant C
   restaurant-a.com      restaurant-b.com     ...
   Docker stack A        Docker stack B
   PostgreSQL A          PostgreSQL B
   Config A (brand,      Config B
   menu, tables, rules)
```

- **Per restaurant:** own containers, own database, own domain/subdomain, own config/env.
- **Shared:** the code. Differences come from **configuration and data**, never from forked code.
- **Rule:** if a restaurant needs something unique, make it a feature flag or config option in core — never a fork.

### 3.2 Modular monolith (no microservices initially)

```
apps/
  web/            Next.js — customer menu, kitchen, waiter, admin (route groups)
  api/            Express API + Socket.IO server
  worker/         BullMQ workers (notifications, payment callbacks, reports)
packages/
  db/             Prisma schema + client + migrations + seed
  shared/         Types, zod schemas, constants (order statuses, roles)
  ai/             LangGraph agents, tools, prompts
  config/         Restaurant config loader & validation
infra/
  docker/         Dockerfiles, docker-compose templates
  scripts/        provision-restaurant, deploy, backup, restore
```

**API modules (inside `apps/api`):**

| Module | Responsibility |
|---|---|
| `auth` | Staff login, roles (owner, manager, kitchen, waiter), JWT/sessions |
| `restaurant` | Settings, branding, hours, taxes |
| `menu` | Categories, items, modifiers, availability |
| `tables` | Tables, QR tokens, waiter assignments |
| `orders` | Order lifecycle, status machine |
| `kitchen` | Queue, stations, priorities |
| `service` | Assistance requests, waiter actions |
| `payments` | Provider adapters, webhooks, reconciliation |
| `ai` | Chat endpoint, agent orchestration, guardrails |
| `analytics` | Aggregations, reports |
| `realtime` | Socket.IO rooms & events |

### 3.3 Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js + TypeScript (+ Tailwind, PWA for staff devices) |
| Backend | Node.js + Express (TypeScript) |
| ORM | Prisma |
| Database | PostgreSQL |
| AI orchestration | LangGraph (JS) |
| LLM | OpenAI or Groq (provider-agnostic adapter) |
| Realtime | Socket.IO |
| Jobs / queues | Redis + BullMQ |
| Payments | Local gateway integrations (adapter pattern) |
| Infra | Docker + VPS, reverse proxy (Caddy/Traefik for auto-HTTPS) |
| Validation | Zod (shared between frontend and backend) |

---

## 4. Core Data Model (first draft)

- **Restaurant** — name, branding, currency, timezone, tax/service settings, payment methods enabled
- **User** (staff) — name, phone/email, role, active
- **Table** — number/label, zone, qrToken, assignedWaiterId
- **Category** — name, sortOrder, visible
- **MenuItem** — name, description, price, image, tags (vegan, spicy…), allergens, available, prepStation
- **ModifierGroup / Modifier** — e.g. size, extras, cooking level, price delta
- **Order** — tableId, status, subtotal, tax, total, source (manual/AI), notes, timestamps per status
- **OrderItem** — menuItemId, qty, unitPrice snapshot, modifiers snapshot, itemStatus
- **Payment** — orderId, provider, amount, status, providerRef, raw webhook log
- **AssistanceRequest** — tableId, type (call waiter, bill, help, AI handoff), status, handledBy
- **AiConversation / AiMessage** — tableSession, messages, resulting order (for audit & tuning)
- **AiConfig** — persona, tone, language(s), upsell rules, featured items, forbidden topics
- **TableSession** — groups a party's orders/visits at a table between seating and payment

**Order status machine:**
`PENDING_PAYMENT? → PLACED → ACCEPTED → PREPARING → READY → SERVED → COMPLETED` (+ `CANCELLED`)
(Pay-first vs pay-after is a per-restaurant config.)

---

## 5. AI Dining Assistant (LangGraph)

**Goals:** help guests choose, answer menu questions, and build a cart — never invent items or prices.

**Agent graph (initial):**
1. **Router** — classify intent: recommend / question / add-to-cart / modify / checkout / human help
2. **Menu tools** (grounded in DB only):
   - `searchMenu(query, filters)`
   - `getItemDetails(itemId)`
   - `getRecommendations(preferences, budget, partySize)`
3. **Cart tools:** `addToCart`, `removeFromCart`, `viewCart` (cart changes require user confirmation in UI)
4. **Handoff tool:** `requestWaiter(reason)` → creates AssistanceRequest
5. **Responder** — answers in restaurant's configured tone and language (English, Kinyarwanda, French as goal)

**Guardrails:**
- Only items/prices returned by tools can be mentioned
- Respect availability (sold-out items excluded)
- Allergen questions → state known data + suggest confirming with staff
- Cost controls: per-session message limits, cheap model for routing, small context
- Log all conversations for review and prompt tuning

**Provider abstraction:** one `LlmProvider` interface so OpenAI/Groq can be swapped per restaurant or by cost.

---

## 6. Payments

- **Adapter pattern:** `PaymentProvider { initiate(), verify(), handleWebhook(), refund() }`
- **Initial targets (Rwanda):** MTN Mobile Money, Airtel Money (via a local aggregator/gateway), card via a gateway, plus "pay cash / pay at counter".
- Webhooks processed by BullMQ worker; idempotent by `providerRef`.
- Daily reconciliation job; admin view of payment status.
- Never store card data — gateway-hosted flows only.

---

## 7. Realtime Events (Socket.IO)

Rooms: `kitchen`, `waiters`, `waiter:{id}`, `table:{sessionId}`, `admin`

| Event | From → To |
|---|---|
| `order.created` | API → kitchen, admin, assigned waiter |
| `order.status_changed` | kitchen → table, waiter, admin |
| `order.ready` | kitchen → waiter (with sound/vibration) |
| `assistance.requested` | customer → waiter(s) |
| `assistance.resolved` | waiter → table |
| `menu.availability_changed` | admin/kitchen → customer menus |

Fallback: polling if socket disconnects; reconnect with state resync.

---

## 8. Multi-Instance Operations (critical)

Because each restaurant is a dedicated deployment, **automation is mandatory**:

| Concern | Approach |
|---|---|
| Provisioning | `scripts/provision-restaurant.sh <slug>` → creates env, DB, compose stack, domain, runs migrations + seed |
| Configuration | One `restaurants/<slug>/config.json` (+ secrets in `.env`) validated by zod at boot |
| Deployments | Versioned Docker images in a registry; one command rolls a version to one/all instances |
| Migrations | Prisma migrations run automatically on container start; backward-compatible changes only |
| Backups | Nightly `pg_dump` per DB → off-server storage; tested restore script; retention 14–30 days |
| Monitoring | Uptime checks per domain, health endpoint, error tracking (e.g. Sentry), log aggregation |
| Alerts | Notify on downtime, failed payments webhooks, failed backups |
| Updates | Staged rollout: internal demo instance → 1 pilot → all |
| Hosting density | Several small restaurants per VPS initially; move large ones to their own VPS |

---

## 9. Security & Reliability

- Role-based access control per staff role
- QR tokens are random and rotatable (not guessable table numbers)
- Rate limiting on public endpoints (ordering, AI chat)
- HTTPS everywhere (auto-certs)
- Secrets per instance, never committed
- Audit log for price changes, refunds, cancellations
- Offline tolerance for kitchen screens (queue local actions, resync)

---

## 10. Roadmap

### Phase 0 — Foundations (Week 1–2)
- Monorepo setup (pnpm workspaces / Turborepo), TypeScript, lint, formatting
- Docker compose: postgres, redis, api, web, worker
- Prisma schema v1 + seed data (demo restaurant)
- Auth + roles
- Restaurant config loader

### Phase 1 — Core ordering MVP (Week 3–6)
- Admin: menu, categories, items, modifiers, tables, QR generation
- Customer menu: browse, cart, place order (pay at table)
- Kitchen dashboard: real-time queue, status updates
- Waiter dashboard: assigned tables, ready notifications, assistance requests
- Order tracking for customers
- **Milestone:** a full order flows from QR → kitchen → waiter → served, with no AI or online payments

### Phase 2 — AI assistant (Week 7–9)
- LangGraph agent with menu/cart/handoff tools
- AI config in admin dashboard
- Conversation logging + review screen
- Multilingual responses
- **Milestone:** guests can order via chat, grounded in real menu data

### Phase 3 — Payments (Week 10–12)
- Payment adapter interface
- First mobile money integration + webhook worker
- Pay-first vs pay-after configuration
- Payments view & reconciliation in admin

### Phase 4 — Ops & pilot launch (Week 13–15)
- Provisioning, deploy, backup and restore scripts
- Monitoring and alerts
- Branding/theming per instance
- **Pilot:** install at 1 restaurant in Kigali, train staff, gather feedback daily

### Phase 5 — Analytics & polish (Week 16+)
- Sales, top items, peak hours, AOV, table turnover
- AI insights (e.g. which recommendations convert)
- Printable QR stand templates
- Second and third restaurant installs; refine the onboarding checklist

### Later (once 5–10 restaurants)
- Central admin console for us (see all instances' health/versions)
- Kitchen printer (thermal) support
- Inventory / stock alerts
- Loyalty & promotions
- Consider moving toward multi-tenant SaaS if install volume justifies it

---

## 11. Restaurant Onboarding Checklist (per installation)

1. Sign agreement; collect logo, colors, menu, prices, photos
2. Collect tables/zones list and staff list with roles
3. Confirm payment methods and gateway accounts
4. Run `provision-restaurant` → domain, DB, config
5. Enter menu & tables; generate and print QR codes
6. Configure AI assistant (tone, featured items, languages)
7. Set up kitchen screen and waiter phones
8. Test end-to-end with staff (dry-run service)
9. Train staff (kitchen, waiters, manager) — 1–2 sessions
10. Go live; on-site support during first service
11. Week-1 check-in; then monthly support/maintenance

---

## 12. Key Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Ops burden of many instances | Automate provisioning/deploy/backups from day one; Docker everywhere |
| Code drift per customer | Config + feature flags only; no forks |
| AI hallucinating items/prices | Tool-grounded answers only; UI confirms cart changes |
| LLM costs | Cheap routing model, message limits, caching, Groq option |
| Unreliable internet in restaurants | PWA, reconnect/resync, pay-at-table fallback |
| Payment gateway integration delays | Ship with cash/pay-at-table first; adapters added incrementally |
| Staff adoption | Simple UIs, training, on-site go-live support |

---

## 13. Immediate Next Steps

1. Initialize the monorepo and Docker compose stack
2. Write Prisma schema v1 and seed a demo restaurant
3. Build the order flow end-to-end (Phase 1 milestone) before adding AI
4. Identify one pilot restaurant and a local payment gateway to integrate
