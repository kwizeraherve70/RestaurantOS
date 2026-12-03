import createMiddleware from 'next-intl/middleware';

import { routing } from './i18n/routing';

export default createMiddleware(routing);

export const config = {
  // Everything except the API proxy, Next.js internals and files with an extension.
  matcher: ['/((?!api|socket\\.io|_next|_vercel|.*\\..*).*)'],
};
