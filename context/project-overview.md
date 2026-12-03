# RestaurantOS AI — Full-stack Web App (custom-installed per restaurant)

## Overview

RestaurantOS AI is a restaurant ordering product sold, installed and maintained by us as a technology provider. We start with restaurants in Kigali, Rwanda. We do **not** start as a self-service SaaS. Each restaurant pays an installation fee plus a recurring software/maintenance fee, and receives a system configured around its own menu, prices, tables, payment methods, kitchen workflow and business rules.

This project is the **one core codebase** behind every installation. Each restaurant runs a dedicated, Docker-based instance (own database, own domain, own config and branding) built from the same code. The product has four interfaces: a customer AI menu reached by table QR code, a kitchen dashboard, a waiter dashboard and a restaurant admin dashboard. Customer-facing text and the AI assistant work in English, Kinyarwanda and French.

Tagline: **[Tagline to confirm]**

## Source Material

- **Business & product plan:** `plan.md` (project root) — derived from the founder's brief. Source of truth for scope, modules, roadmap and business model.
- **Design:** none yet — base theme proposed in `ui-context.md`; each restaurant overrides brand tokens.
- **Per-restaurant material** (menus, logos, prices, table lists) arrives during each installation and lives in `restaurants/<slug>/` — never in app code.
- When sources disagree, `plan.md` wins for scope; the developer decides anything else.

## Goals

1. A guest at any table can scan a QR code, browse the branded menu, order (with or without the AI assistant) and track the order on their phone.
2. Every order reaches the kitchen in real time and the waiter is notified when it is ready.
3. A restaurant owner can manage menu, prices, tables, QR codes, staff and AI behaviour without our help.
4. The AI assistant never invents menu items, prices or availability — every answer is grounded in the restaurant's database.
5. A new restaurant can be provisioned from config with one script, and updates/backups run across all instances automatically.
6. Works on low-end Android phones and unstable restaurant Wi-Fi (fast first load, reconnect and resync).
7. English, Kinyarwanda and French across the customer menu and AI responses.

## Core User Flows

**Guest**
1. Scans the table QR code → menu opens with the table already identified.
2. Browses categories or asks the AI assistant for recommendations.
3. Adds items (AI-proposed cart changes are confirmed in the UI).
4. Checks out: pays by mobile money/card, or chooses pay at table/cash (per restaurant config).
5. Tracks status: placed → accepted → preparing → ready → served. Can call a waiter at any time.

**Staff**
1. Kitchen sees the new order, accepts it, marks it preparing, then ready.
2. The assigned waiter gets a "ready" notification, serves, marks served.
3. Manager reviews orders, payments and analytics in admin.

## Features

### Interfaces / Screens

1. **Customer AI Menu** — branded header, categories, item list/detail (photos, tags, allergens, modifiers), AI chat, cart, checkout, payment, order tracking, call-waiter button.
2. **Kitchen Dashboard** — live order queue, stations, priorities and age timers, status buttons, ready notifications.
3. **Waiter Dashboard** — assigned tables, assistance requests, order tracking, serving status, AI-handoff requests.
4. **Admin Dashboard** — menu & prices, modifiers, availability, tables & QR codes, staff & roles, orders, payments, AI configuration, analytics, restaurant settings (branding, hours, tax/service charge, payment methods).
5. **Staff login** — role-based (owner, manager, kitchen, waiter).

### Cross-cutting

- Real-time updates (Socket.IO) across all interfaces.
- i18n: EN (default), RW, FR.
- Per-restaurant branding and feature flags from config.
- Audit log for price changes, refunds and cancellations.

## Scope

### In Scope

- The four interfaces, auth/roles, order lifecycle, AI assistant, payment adapter + first mobile-money provider, analytics basics.
- Provisioning, deploy, backup/restore and monitoring scripts for dedicated instances.
- Placeholders for every fact not yet confirmed (pricing, provider names, legal text).

### Out Of Scope (for now)

- Self-service SaaS sign-up and shared multi-tenant database.
- Native mobile apps (staff use a PWA).
- Inventory/stock, loyalty, promotions, thermal printers, delivery/takeaway.
- Central "all instances" console for us (later, after 5–10 installs).

## Success Criteria

1. A full order flows QR → kitchen → waiter → served on the demo instance, with live updates and no page reloads.
2. The AI assistant only mentions items and prices returned by its tools (checked by tests on the tool layer and a review of logged conversations).
3. `scripts/provision-restaurant.sh <slug>` brings up a working instance from a config file.
4. `pnpm build`, `pnpm lint`, `pnpm typecheck` and `pnpm test` pass with zero errors.
5. Customer menu is usable at 375 px and loads fast on a throttled 3G profile.
6. Every customer-facing string exists in EN, RW and FR.
