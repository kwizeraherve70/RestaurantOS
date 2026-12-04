# Code Standards

## General

- Keep modules small and single-purpose; fix root causes, not symptoms.
- Respect the system boundaries in `architecture-context.md`.
- `pnpm build`, `pnpm lint`, `pnpm typecheck` and `pnpm test` pass with zero errors and zero warnings.

## TypeScript

- `strict: true` everywhere; no `any` (use `unknown` + narrowing).
- `interface` for object contracts and props; `type` for unions.
- Cross-app types and enums live in `packages/shared`; never redefine `OrderStatus`, `Role` or event names locally.
- `import type` for type-only imports.
- Money is an integer in the smallest unit (RWF has no minor unit → whole francs) with a currency code; never floats.

## Backend (Express API)

- Each module: `<module>.router.ts` → `<module>.service.ts` → `<module>.repository.ts`, plus `<module>.schemas.ts` and `<module>.test.ts`.
- Routers validate input with zod and call services; no Prisma in routers.
- Services hold business rules and emit realtime events; repositories are the only Prisma callers.
- Errors: throw `AppError(code, httpStatus, message)`; a single error middleware returns `{ error: { code, message } }`.
- Auth via middleware: `requireRole('kitchen', 'manager')`.
- Secrets and per-instance values come from env + the validated restaurant config only.
- A new env var also goes in `.env.example` and in `turbo.json` (`globalPassThroughEnv` for runtime settings; a task's `env` only when it changes build output). Turbo runs in strict env mode and drops undeclared vars — local runs hide this because the apps read `.env` themselves.
- Every webhook and job handler is idempotent.

## Database (Prisma)

- Models `PascalCase`, fields `camelCase`, tables mapped to `snake_case`.
- Every model has `id` (cuid), `createdAt`, `updatedAt`.
- Migrations are additive/backward-compatible; destructive changes are split across two releases.
- `OrderItem` stores snapshots of price and modifiers at order time.

## AI (packages/ai)

- Tools have zod-typed inputs/outputs and call injected services, never Prisma directly.
- Prompts live in `packages/ai/src/prompts/` as versioned files, not inline strings.
- The model choice goes through `LlmProvider`; no provider SDK imported outside `providers/`.
- Every conversation is logged to `AiConversation` / `AiMessage`.

## Frontend (Next.js + React)

- Function components; named exports, except Next.js route files (`page.tsx`, `layout.tsx`).
- One component per file, file name = component name; props interface `<Component>Props`.
- Data fetching through `lib/api-client.ts` (typed with shared schemas); sockets through `lib/socket.ts`.
- Server state with TanStack Query; local UI state with `useState`; no global store unless a real need appears.
- `"use client"` only on components that need it.

## Internationalization

- No hardcoded visible text — use `t('area.key')`, including `alt`, `aria-label` and placeholders.
- Namespaces: `common`, `customer`, `kitchen`, `waiter`, `admin`, `ai`.
- Keys camelCase grouped by area (`cart.checkoutButton`); a new key goes into `en`, `rw` and `fr` in the same change.
- RW and FR strings are drafts until a native speaker reviews them (tracked in `progress-tracker.md`).
- Format money and dates with `Intl` helpers in `lib/format.ts`.

## Styling

- Tailwind utilities only; no per-component CSS files.
- Use theme tokens only (`bg-brand`, `text-ink-muted`) — no hex values, no default palette colours.
- New tokens are added to `globals.css` and `ui-context.md` together.
- Mobile first; write class names in full; use `cn()` for conditionals.

## Imports

- Order: Node built-ins (`node:*`), blank line, external packages, blank line, `@resto/*` packages, blank line, `@/` aliases, blank line, relative. Enforced by `import/order` in `@resto/config`.

## Testing

- Unit tests next to the code (`*.test.ts`) with Vitest.
- Required tests: order state machine, payment webhook idempotency, AI tools (grounding: unknown item → no result), RBAC per route.
- Playwright e2e for the full flow QR → kitchen → waiter → served on the seeded demo restaurant: `apps/web/e2e/*.spec.ts`, run with `pnpm e2e` against a migrated, seeded database (starts `pnpm dev` unless `E2E_BASE_URL` points at a running stack; `E2E_CHROME_PATH` uses an installed Chrome). Specs run serially, pick a free table, assert cross-screen changes without reloading, and finish or cancel whatever they created. Each run signs in 3 times — mind the login limit (10 per 15 min per IP).

## Accessibility

- Semantic elements; `button` for actions, links for navigation; one `h1` per page.
- Keyboard reachable with visible focus; status never conveyed by colour alone.

## File Organization

Matches the tree in `architecture-context.md`:

- `apps/web/src/app/[locale]/(customer|staff)/…` — route files only; compose features.
- `apps/web/src/features/<area>/` — area components and hooks (`menu`, `cart`, `chat`, `kitchen`, `waiter`, `admin-*`).
- `apps/web/src/components/ui/` — primitives; `components/common/` — shared composites.
- `apps/api/src/modules/<module>/` — router/service/repository/schemas/tests.
- `apps/worker/src/processors/` — one file per queue.
- `packages/*` — shared code; `infra/` — Docker and scripts; `restaurants/<slug>/` — instance config.
- Hooks named `useSomething.ts`; name files after responsibility, not technology.
