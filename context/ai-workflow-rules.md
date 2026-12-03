# Development Workflow

## Approach

Build incrementally against these spec files — never infer or invent behaviour. `plan.md` is the reference for scope and roadmap; there is no design file yet, so `ui-context.md` is the reference for look and feel. When they disagree, `plan.md` wins for scope; ask before choosing anything else.

## Scoping Rules

- Work on one subsystem or screen at a time (e.g. "Prisma schema v1", "orders module", "kitchen queue screen", "AI menu tools").
- Backend first for each vertical slice: schema → service + tests → router → realtime event → UI.
- Prefer small, verifiable increments; stop after each unit for developer review.

## When To Split Work

Split a step if it combines:

- A UI screen and a new external integration (payments, LLM provider).
- Several API modules at once.
- New primitives and the screen that uses them, when either is large.
- A database migration and unrelated feature work.
- Behaviour not clearly defined in the context files.

If a change can't be verified with `pnpm test` and a quick run of the demo instance, the scope is too broad.

## Handling Missing Requirements

- Don't invent product behaviour; add an open question to `progress-tracker.md` first.
- Don't invent facts (prices, provider names, fees, contacts, legal text). Use placeholders such as `[Payment gateway to confirm]`.
- Seed/demo data is clearly fictional and lives only in `packages/db/seed` (restaurant "Demo Bistro").

## Content Rules

- RW and FR translations are drafts until a native speaker reviews them.
- AI prompts must instruct the model to use tools for all menu facts and to hand off to a waiter when unsure.

## Protected Files

Do not modify unless the task requires it:

- `plan.md` — business plan (reference)
- `restaurants/*/` — real restaurant configs and assets
- `packages/db/prisma/migrations/*` — never edit an applied migration; create a new one
- `apps/web/src/styles/globals.css` tokens — change only together with `ui-context.md`
- `pnpm-lock.yaml`, `turbo.json`, `tsconfig*.json`, `next.config.*`, `infra/docker/*`
- `.env*` files — never commit secrets
- `node_modules/` and third-party internals

## Verification

Before calling a unit done:

1. `pnpm typecheck` and `pnpm build` pass.
2. `pnpm lint` passes with no warnings.
3. `pnpm test` passes; new logic has tests.
4. For DB changes: `pnpm db:migrate` on a fresh database and `pnpm db:seed` succeed.
5. For UI: checked at 375 px and 1280 px (kitchen also at 1920 px landscape), in EN, RW and FR with no missing keys.
6. For realtime: two browser windows (e.g. customer + kitchen) show the event without reload.
7. For the full stack: `docker compose up` brings up the demo instance.

Record in `progress-tracker.md` how each unit was verified and anything not yet verified, with the reason.

## Keeping Docs In Sync

- Folder structure, modules, routes, events, data model → `architecture-context.md`
- Tokens, components, layouts → `ui-context.md`
- Conventions → `code-standards.md`
- Scope → `project-overview.md`

The tracker describes the code as it actually is.

## Before Moving To The Next Unit

1. The unit works end to end within its scope.
2. No invariant in `architecture-context.md` was broken.
3. `progress-tracker.md` is updated.
