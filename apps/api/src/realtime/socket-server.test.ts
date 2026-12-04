import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { pino } from 'pino';
import { io as connect } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { REALTIME_EVENTS, REALTIME_ROOMS } from '@resto/shared';
import type { StaffUser } from '@resto/shared';

import { FAKE_QR } from '@/test/fake-tables-repository';
import { seatGuest, staffToken } from '@/test/helpers';
import { createTestApp } from '@/test/test-app';

import { createSocketServer, parseCookies, SOCKET_PATH, staffRooms } from './socket-server';

describe('staffRooms', () => {
  const user = (role: StaffUser['role']): StaffUser => ({
    id: 'u1',
    name: 'U',
    email: 'u@x.test',
    role,
  });

  it('joins each role to its screens', () => {
    expect(staffRooms(user('kitchen'))).toEqual(['kitchen']);
    expect(staffRooms(user('waiter'))).toEqual(['waiters', 'waiter:u1']);
    expect(staffRooms(user('manager'))).toEqual(['admin', 'kitchen', 'waiters']);
    expect(staffRooms(user('owner'))).toEqual(['admin', 'kitchen', 'waiters']);
  });
});

describe('parseCookies', () => {
  it('reads and decodes cookie pairs', () => {
    expect(parseCookies('a=1; resto_guest=x%20y; bad; =z; q="quoted"')).toEqual({
      a: '1',
      resto_guest: 'x y',
      q: 'quoted',
    });
    expect(parseCookies(undefined)).toEqual({});
  });
});

describe('Socket.IO server', () => {
  let testApp: ReturnType<typeof createTestApp>;
  let url: string;
  let realtime: ReturnType<typeof createSocketServer>;
  const sockets: Socket[] = [];

  beforeEach(async () => {
    testApp = createTestApp();
    const server = createServer(testApp.app);
    realtime = createSocketServer(server, {
      authService: testApp.authService,
      tablesService: testApp.tablesService,
      logger: pino({ level: 'silent' }),
    });
    testApp.publisher.forwardTo = realtime.publisher;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    await realtime.io.close();
  });

  function open(cookie?: string): Socket {
    const socket = connect(url, {
      path: SOCKET_PATH,
      addTrailingSlash: false,
      transports: ['websocket'],
      extraHeaders: cookie ? { cookie } : {},
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    return socket;
  }

  function connected(socket: Socket): Promise<void> {
    return new Promise((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
  }

  function next(socket: Socket, event: string): Promise<unknown> {
    return new Promise((resolve) => socket.once(event, resolve));
  }

  /** Resolves true if the event arrives within `ms`, false otherwise. */
  function arrives(socket: Socket, event: string, ms = 150): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        socket.off(event, onEvent);
        resolve(false);
      }, ms);
      const onEvent = () => {
        clearTimeout(timer);
        resolve(true);
      };
      socket.once(event, onEvent);
    });
  }

  async function staffSocket(role: StaffUser['role']): Promise<Socket> {
    const socket = open(`resto_session=${await staffToken(testApp, role)}`);
    await connected(socket);
    return socket;
  }

  it('rejects connections without a valid session', async () => {
    await expect(connected(open())).rejects.toThrow('UNAUTHENTICATED');
    await expect(connected(open('resto_session=garbage'))).rejects.toThrow('UNAUTHENTICATED');
    await expect(connected(open('resto_guest=garbage'))).rejects.toThrow('UNAUTHENTICATED');
  });

  it('rejects a guest whose session has closed', async () => {
    const cookie = await seatGuest(testApp);
    const [table] = [...testApp.tablesState.sessions.values()];
    if (!table) throw new Error('no session');
    await request(testApp.app)
      .post(`/api/v1/tables/${table.tableId}/close-session`)
      .set('Authorization', `Bearer ${await staffToken(testApp, 'waiter')}`);
    await expect(connected(open(cookie))).rejects.toThrow('UNAUTHENTICATED');
  });

  it('delivers a new order to the kitchen, the assigned waiter, admin and the table only', async () => {
    const guestCookie = await seatGuest(testApp, FAKE_QR.t1);
    const otherGuestCookie = await seatGuest(testApp, FAKE_QR.t2);
    const guest = open(guestCookie);
    const otherGuest = open(otherGuestCookie);
    await Promise.all([connected(guest), connected(otherGuest)]);
    const kitchen = await staffSocket('kitchen');
    const waiter = await staffSocket('waiter');
    const manager = await staffSocket('manager');

    const kitchenGot = next(kitchen, REALTIME_EVENTS.orderCreated);
    const waiterGot = next(waiter, REALTIME_EVENTS.orderCreated);
    const managerGot = next(manager, REALTIME_EVENTS.orderCreated);
    const guestGot = next(guest, REALTIME_EVENTS.orderCreated);
    const otherGuestGot = arrives(otherGuest, REALTIME_EVENTS.orderCreated);

    const placed = await request(testApp.app)
      .post('/api/v1/orders/guest')
      .set('Cookie', guestCookie)
      .send({ items: [{ menuItemId: 'item_fish', quantity: 1 }] });
    expect(placed.status).toBe(201);

    const [kitchenOrder, waiterOrder, managerOrder, guestOrder] = await Promise.all([
      kitchenGot,
      waiterGot,
      managerGot,
      guestGot,
    ]);
    for (const order of [kitchenOrder, waiterOrder, managerOrder, guestOrder]) {
      expect(order).toMatchObject({ id: (placed.body as { id: string }).id, status: 'PLACED' });
    }
    expect(await otherGuestGot).toBe(false);
  });

  it('broadcasts menu availability to everyone, guests included', async () => {
    const guest = open(await seatGuest(testApp));
    await connected(guest);
    const kitchen = await staffSocket('kitchen');
    const guestGot = next(guest, REALTIME_EVENTS.menuAvailabilityChanged);

    const response = await request(testApp.app)
      .put('/api/v1/menu/items/item_fish/availability')
      .set('Authorization', `Bearer ${await staffToken(testApp, 'kitchen')}`)
      .send({ available: false });
    expect(response.status).toBe(200);
    expect(await guestGot).toEqual({ kind: 'item', id: 'item_fish', available: false });
    kitchen.disconnect();
  });

  it('publishes to explicit rooms, and nowhere for an empty list', async () => {
    const kitchen = await staffSocket('kitchen');
    const waiter = await staffSocket('waiter');
    const kitchenGot = next(kitchen, REALTIME_EVENTS.orderReady);
    const waiterGot = arrives(waiter, REALTIME_EVENTS.orderReady);
    realtime.publisher.publish(REALTIME_EVENTS.orderReady, { n: 1 }, [REALTIME_ROOMS.kitchen]);
    expect(await kitchenGot).toEqual({ n: 1 });
    expect(await waiterGot).toBe(false);

    const none = arrives(kitchen, REALTIME_EVENTS.orderReady);
    realtime.publisher.publish(REALTIME_EVENTS.orderReady, { n: 2 }, []);
    expect(await none).toBe(false);
  });

  it('prefers the staff session when both cookies are present', async () => {
    const guestCookie = await seatGuest(testApp);
    const both = open(`${guestCookie}; resto_session=${await staffToken(testApp, 'kitchen')}`);
    await connected(both);
    const got = next(both, REALTIME_EVENTS.orderCreated);
    realtime.publisher.publish(REALTIME_EVENTS.orderCreated, { ok: true }, [
      REALTIME_ROOMS.kitchen,
    ]);
    expect(await got).toEqual({ ok: true });
  });
});
