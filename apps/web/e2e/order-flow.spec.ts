import { expect, request as playwrightRequest, test } from '@playwright/test';
import type { APIRequestContext, Browser, Page } from '@playwright/test';

/**
 * Phase 1 happy path on the seeded demo restaurant, across three browsers at once:
 * guest scans the QR → orders → kitchen accepts, starts, marks ready → waiter serves and
 * completes, and handles a bill request. Every cross-screen change must arrive over the
 * socket: no screen is reloaded while waiting (the 60 s polling fallback is longer than the
 * assertion timeout).
 */

const PASSWORD = process.env.SEED_STAFF_PASSWORD;
const staffEmail = (role: 'kitchen' | 'waiter' | 'manager') => `${role}@demo-bistro.test`;

interface ManagedTable {
  id: string;
  label: string;
  active: boolean;
  qrToken: string;
  openSession: { id: string } | null;
}

interface StaffOrder {
  id: string;
  number: number;
  status: string;
  table: { id: string };
}

let manager: APIRequestContext;
let table: ManagedTable;
let orderNumber: number | undefined;

test.beforeAll(async ({ baseURL }) => {
  expect(PASSWORD, 'SEED_STAFF_PASSWORD must be set (or present in the repo .env)').toBeTruthy();
  manager = await playwrightRequest.newContext({ baseURL });
  const login = await manager.post('/api/v1/auth/login', {
    data: { email: staffEmail('manager'), password: PASSWORD },
  });
  expect(login.status(), 'manager login').toBe(200);

  const { tables } = (await (await manager.get('/api/v1/tables/manage')).json()) as {
    tables: ManagedTable[];
  };
  // A free table, so the run starts from a clean session and leaves other tables alone.
  const free = tables.find((candidate) => candidate.active && !candidate.openSession);
  expect(free, 'the seed needs at least one active table without an open session').toBeTruthy();
  table = free!;
});

test.afterAll(async () => {
  if (!manager) return;
  // Whatever happened, leave the demo clean. The table had no open session when the run
  // started, so every unfinished order on it is ours: finish or cancel each, then close it.
  if (table) {
    const { orders } = (await (await manager.get('/api/v1/orders')).json()) as {
      orders: StaffOrder[];
    };
    for (const order of orders) {
      if (order.table.id !== table.id || ['COMPLETED', 'CANCELLED'].includes(order.status)) {
        continue;
      }
      await manager.post(`/api/v1/orders/${order.id}/status`, {
        data:
          order.status === 'SERVED'
            ? { status: 'COMPLETED' }
            : { status: 'CANCELLED', reason: 'e2e cleanup' },
      });
    }
    await manager.post(`/api/v1/tables/${table.id}/close-session`);
  }
  await manager.dispose();
});

/** Browser dialogs nobody expected on this path (Playwright dismisses them). */
const unexpectedDialogs: string[] = [];

async function openPage(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('dialog', (dialog) => {
    unexpectedDialogs.push(dialog.message());
    void dialog.dismiss();
  });
  return page;
}

async function signIn(page: Page, role: 'kitchen' | 'waiter', home: string) {
  await page.goto('/en/login');
  await page.locator('input[name=email]').fill(staffEmail(role));
  await page.locator('input[name=password]').fill(PASSWORD!);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp(`/en/${home}$`));
  // The connection indicator says Live once the socket has joined its rooms.
  await expect(page.getByText('Live', { exact: true })).toBeVisible();
}

test('QR → kitchen → waiter → served, live on every screen', async ({ browser }) => {
  const kitchen = await openPage(browser, { width: 1280, height: 900 });
  const waiter = await openPage(browser, { width: 390, height: 844 });
  const guest = await openPage(browser, { width: 375, height: 812 });

  await test.step('staff sign in', async () => {
    await signIn(kitchen, 'kitchen', 'kitchen');
    await signIn(waiter, 'waiter', 'waiter');
  });

  await test.step('guest scans the QR code and orders', async () => {
    await guest.goto(`/en/t/${table.qrToken}`);
    const item = guest.locator('main ul button:not([disabled])').first();
    await item.click();
    const sheet = guest.locator('dialog[open]');
    await expect(sheet).toBeVisible();
    // Pick the first option in every group, so required choices are satisfied.
    for (const group of await sheet.locator('fieldset').all()) {
      const option = group.locator('input:not([disabled])').first();
      if ((await option.count()) > 0) await option.check();
    }
    await sheet.getByRole('button', { name: /^Add ·/ }).click();
    await expect(sheet).toBeHidden();

    await guest.getByRole('link', { name: /^View cart/ }).click();
    await guest.getByRole('button', { name: 'Send order to the kitchen' }).click();
    await expect(guest).toHaveURL(/\/orders$/);

    const heading = guest.locator('article h2').first();
    await expect(heading).toContainText('Order #');
    // The heading is "Order #N" followed by the time in a span; read only the text node.
    const headingText = await heading.evaluate((node) => node.firstChild?.textContent ?? '');
    orderNumber = Number(/Order #(\d+)/.exec(headingText)?.[1]);
    expect(orderNumber).toBeGreaterThan(0);
  });

  const guestOrder = () =>
    guest.locator('article').filter({
      has: guest.locator('h2', { hasText: new RegExp(`Order #${orderNumber}(?!\\d)`) }),
    });
  const ticket = () =>
    kitchen.getByRole('article', { name: `Order ${orderNumber}, table ${table.label}` });
  const waiterOrder = () =>
    waiter.locator('li').filter({ hasText: new RegExp(`^#${orderNumber} ·`) });

  await test.step('kitchen gets the ticket live and cooks it', async () => {
    await expect(ticket()).toBeVisible();
    for (const [action, guestSees] of [
      ['Accept', 'Accepted'],
      ['Start', 'Preparing'],
      ['Ready', 'Ready'],
    ] as const) {
      await ticket().getByRole('button', { name: action, exact: true }).click();
      await expect(guestOrder().locator('header')).toContainText(guestSees);
    }
    await expect(ticket()).toContainText('Waiting for the waiter');
  });

  await test.step('waiter is told it is ready, serves and completes it', async () => {
    await expect(
      waiter.getByText(`Order #${orderNumber} for table ${table.label} is ready`),
    ).toBeVisible();
    await waiter.getByRole('tab', { name: 'Orders' }).click();
    await waiterOrder().getByRole('button', { name: 'Mark served' }).click();
    await expect(guestOrder().locator('header')).toContainText('Served');
    // Served orders leave the kitchen board.
    await expect(ticket()).toHaveCount(0);

    await waiterOrder().getByRole('button', { name: 'Paid & done' }).click();
    await expect(guestOrder().locator('header')).toContainText('Completed');
    await expect(waiterOrder()).toHaveCount(0);
  });

  await test.step('guest asks for the bill, waiter handles it live', async () => {
    await guest.getByRole('button', { name: 'Call waiter' }).click();
    const sheet = guest.locator('dialog[open]');
    await sheet.getByRole('button', { name: 'Ask for the bill' }).click();
    await expect(sheet.getByText('Sent', { exact: true })).toBeVisible();

    await waiter.getByRole('tab', { name: 'Requests' }).click();
    const requestCard = waiter
      .locator('li')
      .filter({ hasText: `Table ${table.label}` })
      .filter({ hasText: 'Wants the bill' });
    await requestCard.getByRole('button', { name: 'On my way' }).click();
    await expect(sheet.getByText('On the way', { exact: true })).toBeVisible();
    await requestCard.getByRole('button', { name: 'Done' }).click();
    await expect(requestCard).toHaveCount(0);
    await expect(sheet.getByText('On the way', { exact: true })).toHaveCount(0);
  });

  expect(unexpectedDialogs).toEqual([]);
});
