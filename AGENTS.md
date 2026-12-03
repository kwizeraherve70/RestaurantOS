# RestaurantOS AI — Agent Rules

This is a **pnpm/Turborepo monorepo: Next.js + TypeScript + Tailwind v4 frontend, Node.js + Express API, Prisma + PostgreSQL, Socket.IO, Redis + BullMQ, LangGraph AI**, deployed as one dedicated Docker instance per restaurant. It is NOT a multi-tenant SaaS and NOT microservices — and Next.js is UI-only: no business logic, Prisma or data-writing API routes/server actions in `apps/web`.

## Application Building Context

Read the following files in order before implementing or making any architectural decision:

1. `context/project-overview.md` — product definition, goals, features, and scope
2. `context/architecture-context.md` — stack, folder structure, boundaries, data model, and invariants
3. `context/ui-context.md` — theme, colours, typography, layout, and component conventions
4. `context/code-standards.md` — implementation rules and conventions
5. `context/ai-workflow-rules.md` — development workflow, scoping rules, and delivery approach
6. `context/progress-tracker.md` — current phase, completed work, open questions, and next steps

The business and product plan is `plan.md` in the project root. Real restaurant configs and assets live in `restaurants/<slug>/`. Treat both as read-only reference.

Update `context/progress-tracker.md` after each meaningful implementation change.

If the implementation changes the architecture, scope, or standards documented in the context files, update the relevant file before continuing.
