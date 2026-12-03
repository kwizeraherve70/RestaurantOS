import type { CookieOptions } from 'express';

export const SESSION_COOKIE = 'resto_session';
/** Anonymous guest token, bound to one table session. */
export const GUEST_COOKIE = 'resto_guest';

export function sessionCookieOptions(secure: boolean, maxAgeMs: number): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: maxAgeMs };
}
