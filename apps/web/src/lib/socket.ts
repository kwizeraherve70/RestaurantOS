import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';

/**
 * Creates (without connecting) a Socket.IO client for this origin. The API authenticates the
 * socket from the same httpOnly cookies as REST (staff session or guest table session).
 * Path has no trailing slash to match the API and the Next.js dev rewrite.
 */
export function createSocket(): Socket {
  return io({
    path: '/socket.io',
    addTrailingSlash: false,
    autoConnect: false,
    withCredentials: true,
    reconnectionDelayMax: 10_000,
  });
}
