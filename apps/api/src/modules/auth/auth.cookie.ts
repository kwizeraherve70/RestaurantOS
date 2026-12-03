import type { CookieOptions } from 'express';

export const SESSION_COOKIE = 'resto_session';

export function sessionCookieOptions(secure: boolean, maxAgeMs: number): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: maxAgeMs };
}
