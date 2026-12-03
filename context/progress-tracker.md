# Progress Tracker

Update this file whenever the current phase, active feature, or implementation state changes.

## Current Phase

- **Phase 0 · Context and planning — 2026-12-02.** Context pack created from `plan.md` (the founder's brief). No code yet.

## Current Goal

- Developer reviews the context files and the decisions pending below, then Phase 0 setup starts.

## Roadmap

| Phase | Work | Status | Needs decided / from restaurant |
| --- | --- | --- | --- |
| 0 · Foundations | pnpm + Turborepo monorepo, TS/ESLint/Prettier, Docker Compose (postgres, redis, api, web, worker), Prisma schema v1 + Demo Bistro seed, auth + roles, restaurant config loader, next-intl (en/rw/fr), theme tokens | — | — |
| 1 · Ordering MVP | Admin: menu, modifiers, tables, QR generation · Customer: menu, cart, place order (pay at table), tracking · Kitchen queue · Waiter: tables, ready notifications, assistance requests · Socket.IO events | — | — |
| 2 · AI assistant | LangGraph agent, menu/cart/handoff tools, AI config screen, conversation log + review, multilingual replies | — | LLM provider |
| 3 · Payments | `PaymentProvider` interface, first mobile-money adapter, webhook worker, pay-first vs pay-after, payments view + reconciliation | — | Payment gateway account |
| 4 · Ops & pilot | Provision/deploy/backup/restore scripts, monitoring + alerts, per-instance branding, pilot install in Kigali, staff training | — | Pilot restaurant, VPS, domain |
| 5 · Analytics & polish | Sales, top items, peak hours, AOV, AI conversion insights, printable QR stands, installs #2–3 | — | — |

Target timeline from `plan.md`: ~16 weeks for phases 0–5.

## Completed

- 2026-12-02 — Wrote `plan.md` (business model, interfaces, architecture, roadmap).
- 2026-12-02 — Created the `context/` files, `AGENTS.md` and `CLAUDE.md`.

## In Progress

- None.

## Next Up

- Phase 0, unit 1: scaffold the monorepo (`apps/web`, `apps/api`, `apps/worker`, `packages/*`), shared tsconfig/eslint, `docker-compose.yml` for local dev.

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

## Architecture Decisions

- 2026-12-02: Custom-installed product — one codebase, dedicated Docker instance + database per restaurant (from `plan.md`).
- 2026-12-02: Modular monolith — Next.js + Express + Prisma/PostgreSQL + Socket.IO + Redis/BullMQ + LangGraph (from `plan.md`).
- 2026-12-02: Next.js is UI-only; all business logic in the Express API (default).
- 2026-12-02: Languages EN (default), RW, FR (user decision).
- 2026-12-02: No design file — neutral base theme with per-restaurant brand token overrides (user decision).
- 2026-12-02: Unconfirmed facts are bracketed placeholders.

## Session Notes

- Planned commands (once scaffolded): `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:migrate`, `pnpm db:seed`, `docker compose up`.
- Project is not a git repository yet — initialise git in Phase 0.
