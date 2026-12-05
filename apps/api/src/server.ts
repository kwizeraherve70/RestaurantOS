import { createServer } from 'node:http';

import { createLlmProvider } from '@resto/ai';
import type { LlmProviderName } from '@resto/ai';
import { createPrismaClient } from '@resto/db';

import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { llmSettingsFromEnv } from '@/config/llm';
import { paymentGatewayFromEnv } from '@/config/payments';
import { loadRestaurantConfig } from '@/config/restaurant-config';
import { createLogger } from '@/lib/logger';
import { createAiRepository } from '@/modules/ai/ai.repository';
import { createAiService } from '@/modules/ai/ai.service';
import { createAuthRepository } from '@/modules/auth/auth.repository';
import { createAuthService } from '@/modules/auth/auth.service';
import { createStaffRepository } from '@/modules/auth/staff.repository';
import { createStaffService } from '@/modules/auth/staff.service';
import { createMenuRepository } from '@/modules/menu/menu.repository';
import { createMenuService } from '@/modules/menu/menu.service';
import { createOrdersRepository } from '@/modules/orders/orders.repository';
import { createOrdersService } from '@/modules/orders/orders.service';
import { createPaymentsRepository } from '@/modules/payments/payments.repository';
import { createPaymentsService } from '@/modules/payments/payments.service';
import { createRestaurantRepository } from '@/modules/restaurant/restaurant.repository';
import { createRestaurantService } from '@/modules/restaurant/restaurant.service';
import { createTablesRepository } from '@/modules/tables/tables.repository';
import { createTablesService } from '@/modules/tables/tables.service';
import { createServiceRepository } from '@/modules/service/service.repository';
import { createServiceService } from '@/modules/service/service.service';
import type { RealtimePublisher } from '@/realtime/publisher';
import { createSocketServer } from '@/realtime/socket-server';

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

  // Services are built before the HTTP server exists; the Socket.IO publisher is attached
  // once it does. Nothing publishes before `listen`, so no event is lost.
  let socketPublisher: RealtimePublisher | null = null;
  const publisher: RealtimePublisher = {
    publish: (event, payload, rooms) => socketPublisher?.publish(event, payload, rooms),
  };
  const menuService = createMenuService({
    repository: createMenuRepository(prisma),
    publisher,
    currency: restaurantConfig.currency,
  });

  const payments = paymentGatewayFromEnv(env, restaurantConfig.currency);
  if (payments.problem) logger.warn(payments.problem);
  const onlinePayments = restaurantConfig.features.onlinePayments && payments.gateway !== null;
  logger.info({ gateway: payments.gateway?.id ?? 'none', onlinePayments }, 'Payment gateway');

  const restaurantService = createRestaurantService(
    createRestaurantRepository(prisma),
    restaurantConfig,
    { onlinePayments },
  );
  const ordersService = createOrdersService({
    repository: createOrdersRepository(prisma),
    menu: menuService,
    pricing: restaurantService,
    publisher,
    currency: restaurantConfig.currency,
    paymentMode: restaurantConfig.ordering.paymentMode,
    onlinePayments,
  });
  const paymentsService = createPaymentsService({
    repository: createPaymentsRepository(prisma),
    orders: ordersService,
    publisher,
    gateway: payments.gateway,
    onlinePaymentsFeature: restaurantConfig.features.onlinePayments,
    publicWebUrl: env.PUBLIC_WEB_URL,
    logger,
  });
  const tablesService = createTablesService({
    repository: createTablesRepository(prisma),
    staff: authService,
    orders: ordersService,
  });
  const staffService = createStaffService({
    repository: createStaffRepository(prisma),
    floor: tablesService,
  });

  const serviceService = createServiceService({
    repository: createServiceRepository(prisma),
    publisher,
  });

  const llmSettings = llmSettingsFromEnv(env);
  const llmProvider = createLlmProvider(llmSettings, {
    onFallback: (error, from, to) =>
      logger.warn(
        { err: error, status: error.status, from: from.label, to: to.label },
        'LLM primary failed; using backup',
      ),
  });
  const providerOrder = (
    [llmSettings.primary, llmSettings.primary === 'groq' ? 'anthropic' : 'groq'] as const
  ).filter((name): name is LlmProviderName => Boolean(llmSettings[name]));
  logger.info({ llm: llmProvider?.label ?? 'off' }, 'AI assistant provider');

  const aiService = createAiService({
    repository: createAiRepository(prisma),
    provider: llmProvider,
    providerOrder,
    menu: menuService,
    pricing: restaurantService,
    handoff: serviceService,
    restaurant: {
      name: restaurantConfig.name,
      currency: restaurantConfig.currency,
      featureEnabled: restaurantConfig.features.aiAssistant,
    },
    logger,
  });

  const app = createApp({
    restaurantConfig,
    authService,
    staffService,
    menuService,
    tablesService,
    ordersService,
    serviceService,
    restaurantService,
    aiService,
    paymentsService,
    checkDatabase: async () => {
      await prisma.$queryRaw`SELECT 1`;
    },
    logger,
    version: env.APP_VERSION,
    cookieSecure: env.COOKIE_SECURE,
    trustProxy: env.TRUST_PROXY,
  });

  const server = createServer(app);
  const realtime = createSocketServer(server, { authService, tablesService, logger });
  socketPublisher = realtime.publisher;
  server.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT }, `API ready for ${restaurantConfig.name}`);
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    // Disconnects sockets, then closes the HTTP server.
    void realtime.io.close(() => {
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
