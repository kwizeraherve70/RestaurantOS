import { createServer } from 'node:http';

import { createPrismaClient } from '@resto/db';

import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { loadRestaurantConfig } from '@/config/restaurant-config';
import { createLogger } from '@/lib/logger';
import { createAuthRepository } from '@/modules/auth/auth.repository';
import { createAuthService } from '@/modules/auth/auth.service';

async function main(): Promise<void> {
  const env = loadEnv();
  const restaurantConfig = await loadRestaurantConfig(env.RESTAURANT_CONFIG_PATH);
  const logger = createLogger(env.LOG_LEVEL, restaurantConfig.slug);
  const prisma = createPrismaClient(env.DATABASE_URL);

  const authService = createAuthService({
    repository: createAuthRepository(prisma),
    jwtSecret: env.JWT_SECRET,
    sessionTtlSeconds: env.SESSION_TTL_HOURS * 60 * 60,
    audience: restaurantConfig.slug,
  });

  const app = createApp({
    restaurantConfig,
    authService,
    checkDatabase: async () => {
      await prisma.$queryRaw`SELECT 1`;
    },
    logger,
    version: env.APP_VERSION,
    cookieSecure: env.COOKIE_SECURE,
    trustProxy: env.TRUST_PROXY,
  });

  const server = createServer(app);
  server.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT }, `API ready for ${restaurantConfig.name}`);
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
