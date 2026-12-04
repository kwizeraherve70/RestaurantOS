import type { Server as HttpServer } from 'node:http';

import { Server } from 'socket.io';
import type { Socket } from 'socket.io';

import { REALTIME_ROOMS } from '@resto/shared';
import type { GuestSessionResponse, Role, StaffUser } from '@resto/shared';

import type { Logger } from '@/lib/logger';
import { GUEST_COOKIE, SESSION_COOKIE } from '@/modules/auth/auth.cookie';
import type { AuthService } from '@/modules/auth/auth.service';
import type { TablesService } from '@/modules/tables/tables.service';

import type { RealtimePublisher } from './publisher';

/** Socket.IO path. No trailing slash, so the Next.js dev rewrite can proxy it unchanged. */
export const SOCKET_PATH = '/socket.io';

export interface SocketServerOptions {
  authService: Pick<AuthService, 'verifySession' | 'verifyGuestToken'>;
  tablesService: Pick<TablesService, 'resolveGuestSession'>;
  logger: Logger;
}

export type SocketIdentity =
  { kind: 'staff'; user: StaffUser } | { kind: 'guest'; guest: GuestSessionResponse };

/** Server → client events carry one JSON payload; clients send no events. */
type EventMap = Record<string, (payload: unknown) => void>;

interface SocketData {
  identity: SocketIdentity;
}

/** Rooms a staff member joins: their role's screens plus their personal waiter room. */
export function staffRooms(user: StaffUser): string[] {
  const byRole: Record<Role, string[]> = {
    kitchen: [REALTIME_ROOMS.kitchen],
    waiter: [REALTIME_ROOMS.waiters, REALTIME_ROOMS.waiter(user.id)],
    // Managers and owners can open every staff screen, so they hear everything staff-side.
    manager: [REALTIME_ROOMS.admin, REALTIME_ROOMS.kitchen, REALTIME_ROOMS.waiters],
    owner: [REALTIME_ROOMS.admin, REALTIME_ROOMS.kitchen, REALTIME_ROOMS.waiters],
  };
  return byRole[user.role];
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    const name = index > 0 ? part.slice(0, index).trim() : '';
    if (!name) continue;
    const raw = part
      .slice(index + 1)
      .trim()
      .replace(/^"(.*)"$/, '$1');
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw;
    }
  }
  return cookies;
}

/**
 * Who is connecting. A staff session wins over a guest cookie (a manager testing the guest
 * page on the same browser stays staff). Throws when neither is valid.
 */
async function identify(socket: Socket, options: SocketServerOptions): Promise<SocketIdentity> {
  const cookies = parseCookies(socket.handshake.headers.cookie);
  const staffToken = cookies[SESSION_COOKIE];
  if (staffToken) {
    try {
      return { kind: 'staff', user: await options.authService.verifySession(staffToken) };
    } catch {
      // Fall through to the guest cookie.
    }
  }
  const guestToken = cookies[GUEST_COOKIE];
  if (guestToken) {
    const claims = await options.authService.verifyGuestToken(guestToken);
    return { kind: 'guest', guest: await options.tablesService.resolveGuestSession(claims) };
  }
  throw new Error('UNAUTHENTICATED');
}

/**
 * Attaches Socket.IO to the HTTP server. Sockets only receive events; every action goes
 * through the REST API. Clients refetch over REST after (re)connecting — events are not
 * replayed.
 */
export function createSocketServer(httpServer: HttpServer, options: SocketServerOptions) {
  // Same origin only (browser → Caddy or the Next.js dev proxy), so no CORS options.
  const io = new Server<EventMap, EventMap, EventMap, SocketData>(httpServer, {
    path: SOCKET_PATH,
    addTrailingSlash: false,
    serveClient: false,
  });

  io.use((socket, next) => {
    identify(socket, options)
      .then((identity) => {
        socket.data.identity = identity;
        next();
      })
      .catch(() => {
        next(new Error('UNAUTHENTICATED'));
      });
  });

  io.on('connection', (socket) => {
    const { identity } = socket.data;
    const rooms =
      identity.kind === 'staff'
        ? staffRooms(identity.user)
        : [REALTIME_ROOMS.table(identity.guest.session.id)];
    void socket.join(rooms);
    options.logger.debug(
      { socketId: socket.id, kind: identity.kind, rooms },
      'Realtime client connected',
    );
  });

  const publisher: RealtimePublisher = {
    publish(event, payload, rooms) {
      if (rooms === undefined) io.emit(event, payload);
      else if (rooms.length > 0) io.to([...rooms]).emit(event, payload);
    },
  };

  return { io, publisher };
}
