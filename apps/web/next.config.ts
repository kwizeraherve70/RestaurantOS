import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// The web app never talks to the database: it only proxies /api/v1 and /socket.io to the API.
// In Docker, Caddy routes /api and /socket.io to the API before requests reach Next.js.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  transpilePackages: ['@resto/shared'],
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${apiUrl}/api/v1/:path*` },
      // Socket.IO in dev (long-polling and websocket upgrades); Caddy does this in Docker.
      { source: '/socket.io', destination: `${apiUrl}/socket.io` },
    ];
  },
};

export default withNextIntl(nextConfig);
