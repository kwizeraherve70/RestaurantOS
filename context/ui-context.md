# UI Context

## Design source

**No design file yet — base theme proposed below, awaiting approval.** Every restaurant instance overrides the brand tokens (logo, primary, accent, heading font) from `restaurants/<slug>/config.json`; layouts stay the same across restaurants.

Two visual modes share one token set:

| Surface | Device | Mood |
| --- | --- | --- |
| Customer menu | Guest phone (375–430 px) | Warm, appetising, photo-led, restaurant-branded |
| Kitchen | Wall tablet/screen (1024–1920 px), landscape | High-contrast, large type, readable from 2 m |
| Waiter | Staff phone (PWA) | Compact, big tap targets, one-handed |
| Admin | Laptop (1280 px+) and tablet | Calm, dense tables and forms |

**Content rule:** restaurant facts (menu, prices, hours) come from the instance's data; never mock-looking real data in production.

## Theme

Neutral warm base so any restaurant brand sits on top. All tokens are CSS variables in `apps/web/src/styles/globals.css` (`@theme`); brand tokens are overwritten at runtime from the restaurant config.

| Role | Token | Default hex |
| --- | --- | --- |
| **Brand primary** — buttons, active states (overridable) | `brand` | `#B4462B` |
| Brand primary hover | `brand-strong` | `#93361F` |
| Brand on-primary text | `brand-contrast` | `#FFFFFF` |
| **Accent** — badges, highlights (overridable) | `accent` | `#E9A23B` |
| Page background | `surface` | `#FBF8F4` |
| Card background | `surface-raised` | `#FFFFFF` |
| Borders | `line` | `#E7E0D8` |
| Body text | `ink` | `#1F1A17` |
| Muted text | `ink-muted` | `#6B625B` |
| Success / ready | `status-ready` | `#1F8A4C` |
| Preparing | `status-preparing` | `#C27C0E` |
| New / attention | `status-new` | `#2563EB` |
| Error / late | `danger` | `#C62828` |
| Kitchen dark background | `kds-bg` | `#111418` |

Brand overrides are checked at provisioning: `brand` vs `brand-contrast` must reach 4.5:1, otherwise the script fails.

## Typography

| Role | Font | Token |
| --- | --- | --- |
| Headings (overridable) | Fraunces | `font-display` |
| Body, UI, numbers | Inter (tabular numbers for prices/timers) | `font-sans` |

- Customer h1 (restaurant name): 600, 24–28 px. Item names 600, 16–17 px. Prices `tabular-nums`.
- Kitchen ticket order number 700, 32 px; item lines 20 px minimum.
- Admin page h1 600, 24 px; table text 14 px.

## Radius, borders, shadow

- Buttons and inputs `rounded-lg`; chips/badges `rounded-full`.
- Cards `rounded-2xl` with `border-line`, no heavy shadows; bottom sheets `rounded-t-3xl`.

## Layout

- Customer: single column, sticky category bar, sticky bottom cart/AI bar, bottom sheets for item detail and chat.
- Kitchen: horizontal columns by status (New · Preparing · Ready), tickets sorted by age.
- Waiter: tabs — Tables · Requests · Orders; badge counts.
- Admin: left sidebar (collapses below `lg`), content max `max-w-6xl`, gutters `px-4 lg:px-8`.

## Components

- **Button** — variants `primary`, `secondary`, `ghost`, `danger`; sizes `sm / md / lg / xl` (`xl` for kitchen).
- **Badge / StatusBadge** — one tone per order status token.
- **Card**, **BottomSheet**, **Dialog** (native `<dialog>`), **Tabs**, **Toast**, **Input / Select / Textarea / Switch**, **DataTable**, **EmptyState**, **Skeleton**.
- Shared composites: `MenuItemCard`, `ModifierPicker`, `CartBar`, `ChatPanel`, `OrderTicket`, `OrderTimeline`, `TableTile`, `AssistanceRequestCard`, `QrCodeCard`, `StatCard`, `LanguageSwitcher`, `ConnectionIndicator`.
- Implemented so far (`components/ui`): `Button`, `Input`, `Textarea`, `Select`, `Switch` (`role="switch"`), `Badge`, `Dialog` (native `<dialog>`, `sheet` variant = bottom sheet on phones), `Tabs` (WAI-ARIA, arrow keys). `components/common`: `EmptyState`, `LanguageSwitcher`, `OrderStatusBadge`, `ConnectionIndicator`, `RealtimeProvider`. Area composites live in `features/*` (`MenuItemCard`, `ModifierPicker`, `OrderTicket`, panels).
- Kitchen: dark `kds-bg` content area under a light header; tickets are light cards, order number 32 px bold, lines 20 px, actions `xl` (56 px). A ticket counts as late after 15 min (`LATE_AFTER_MINUTES`) and gets a `danger` border + "Late" label.
- AI chat (`features/chat`): "Ask" button in the guest bottom bar (beside the cart, full width when the cart is empty) opens a `Dialog` sheet; guest bubbles `bg-brand` right-aligned, assistant bubbles `bg-surface-raised` bordered, left; composer in the sheet footer; suggestion chips (`rounded-full`, 44 px) when empty. Cart proposals are cards with item, options, price and one confirm button; once applied, or no longer possible, the card says so instead.
- Payments: guest order cards show "Paid" (`text-status-ready`) or what is left plus a "Pay … online" button and a small note that the card may be charged in USD; after the gateway redirect a bordered notice (green / danger) says how it went. Waiter cards show the amount due and a "Record payment" `FormDialog` (method as radio chips, amount prefilled with what is due). `/admin/payments`: "Needs attention" list (first 5, then "Show all"), filters, totals cards per method, payments table with status badges and row actions; void/refund need a reason. Tables that scroll sideways need `relative` on the scroll container (an `sr-only` header otherwise widens the page).
- Admin staff / orders / settings: staff table with the name column `min-w-56` and emails `wrap-anywhere` (no mid-word breaks on desktop), row actions on one line (`whitespace-nowrap`), rows the actor can't manage show "Owner only"; deactivate/reactivate use the browser confirm. Orders: filter grid (number search disables the other filters), table + "Show more orders", detail in a `Dialog` with lines, totals `dl`, timeline, payments and a cancel button (reuses `CancelOrderDialog` with `messages="admin.orders.cancel"`). Settings: one form (tax %, service %, includes-tax checkbox, per-day hours editor with native time inputs), then a read-only "Installation setup" `dl`.
- Admin AI review: flagged messages get a `danger` border and `danger` badges; tool results are collapsed in `<details>`.
- Confirmations (cancel order, close table, delete, new QR code) currently use the browser's `window.confirm`; replace with `Dialog` when the design pass happens.

## Forms

- Labels above fields, required marked with `*`; errors in `danger` below field, focus moves to the first invalid field.
- All validation uses the shared zod schemas.

## Media

- Menu photos uploaded per restaurant; missing photo → neutral placeholder tile with the item initial.
- Images served resized (WebP) and lazy-loaded.

## Realtime & offline feedback

- `ConnectionIndicator` shows online / reconnecting / offline in staff dashboards.
- New kitchen orders and ready notifications play a sound and flash; waiters also get vibration where supported.

## Accessibility

- Visible focus ring (`ring-2 ring-brand ring-offset-2`) on all surfaces.
- Minimum tap target 44 px (56 px on kitchen screens).
- Status is never shown by colour alone — always label + colour.
- Chat responses are announced in an `aria-live="polite"` region.
