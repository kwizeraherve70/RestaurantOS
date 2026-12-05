import cookieParser from 'cookie-parser';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import type { RestaurantConfig } from '@resto/shared';

import type { Logger } from '@/lib/logger';
import { createErrorHandler, notFoundHandler } from '@/middleware/error-handler';
import { createAiRouter } from '@/modules/ai/ai.router';
import type { AiRouterOptions } from '@/modules/ai/ai.router';
import type { AiService } from '@/modules/ai/ai.service';
import { createAuthRouter } from '@/modules/auth/auth.router';
import type { AuthRouterOptions } from '@/modules/auth/auth.router';
import type { AuthService } from '@/modules/auth/auth.service';
import { createStaffRouter } from '@/modules/auth/staff.router';
import type { StaffService } from '@/modules/auth/staff.service';
import { createHealthRouter } from '@/modules/health/health.router';
import { createMenuRouter } from '@/modules/menu/menu.router';
import type { MenuService } from '@/modules/menu/menu.service';
import { createOrdersRouter } from '@/modules/orders/orders.router';
import type { OrdersRouterOptions } from '@/modules/orders/orders.router';
import type { OrdersService } from '@/modules/orders/orders.service';
import {
  createPaymentsRouter,
  createPaymentWebhookRouter,
} from '@/modules/payments/payments.router';
import type { PaymentsRouterOptions } from '@/modules/payments/payments.router';
import type { PaymentsService } from '@/modules/payments/payments.service';
import { createRestaurantRouter } from '@/modules/restaurant/restaurant.router';
import type { RestaurantService } from '@/modules/restaurant/restaurant.service';
import { createServiceRouter } from '@/modules/service/service.router';
import type { ServiceRouterOptions } from '@/modules/service/service.router';
import type { ServiceService } from '@/modules/service/service.service';
import { createTablesRouter } from '@/modules/tables/tables.router';
import type { TablesRouterOptions } from '@/modules/tables/tables.router';
import type { TablesService } from '@/modules/tables/tables.service';

export interface AppDependencies {
  restaurantConfig: RestaurantConfig;
  authService: AuthService;
  staffService: StaffService;
  menuService: MenuService;
  tablesService: TablesService;
  ordersService: OrdersService;
  serviceService: ServiceService;
  restaurantService: RestaurantService;
  aiService: AiService;
  paymentsService: PaymentsService;
  checkDatabase: () => Promise<void>;
  logger: Logger;
  version: string;
  cookieSecure: boolean;
  trustProxy: number;
  loginRateLimit?: AuthRouterOptions['loginRateLimit'];
  guestRateLimit?: TablesRouterOptions['guestRateLimit'];
  placeOrderRateLimit?: OrdersRouterOptions['placeOrderRateLimit'];
  assistanceRateLimit?: ServiceRouterOptions['assistanceRateLimit'];
  chatRateLimit?: AiRouterOptions['chatRateLimit'];
  checkoutRateLimit?: PaymentsRouterOptions['checkoutRateLimit'];
}

export const API_PREFIX = '/api/v1';

/** Builds the Express app from injected dependencies (no I/O here, so tests can use fakes). */
export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.trustProxy);

  app.use(helmet());
  app.use(pinoHttp({ logger: deps.logger }));
  // Raw body (signatures cover the exact bytes), so before the JSON parser.
  app.use(`${API_PREFIX}/payments/webhooks`, createPaymentWebhookRouter(deps.paymentsService));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use(
    `${API_PREFIX}/health`,
    createHealthRouter({
      restaurant: deps.restaurantConfig.slug,
      version: deps.version,
      checkDatabase: deps.checkDatabase,
      logger: deps.logger,
    }),
  );
  app.use(
    `${API_PREFIX}/auth`,
    createAuthRouter({
      authService: deps.authService,
      cookieSecure: deps.cookieSecure,
      loginRateLimit: deps.loginRateLimit,
    }),
  );

  app.use(`${API_PREFIX}/staff`, createStaffRouter(deps.authService, deps.staffService));
  app.use(
    `${API_PREFIX}/restaurant`,
    createRestaurantRouter(deps.restaurantService, deps.authService),
  );

  app.use(
    `${API_PREFIX}/menu`,
    createMenuRouter({ menuService: deps.menuService, authService: deps.authService }),
  );

  app.use(
    `${API_PREFIX}/tables`,
    createTablesRouter({
      tablesService: deps.tablesService,
      authService: deps.authService,
      cookieSecure: deps.cookieSecure,
      guestRateLimit: deps.guestRateLimit,
    }),
  );

  app.use(
    `${API_PREFIX}/orders`,
    createOrdersRouter({
      ordersService: deps.ordersService,
      authService: deps.authService,
      tablesService: deps.tablesService,
      placeOrderRateLimit: deps.placeOrderRateLimit,
    }),
  );

  app.use(
    `${API_PREFIX}/service`,
    createServiceRouter({
      serviceService: deps.serviceService,
      authService: deps.authService,
      tablesService: deps.tablesService,
      assistanceRateLimit: deps.assistanceRateLimit,
    }),
  );

  app.use(
    `${API_PREFIX}/ai`,
    createAiRouter({
      aiService: deps.aiService,
      authService: deps.authService,
      tablesService: deps.tablesService,
      chatRateLimit: deps.chatRateLimit,
    }),
  );

  app.use(
    `${API_PREFIX}/payments`,
    createPaymentsRouter({
      paymentsService: deps.paymentsService,
      authService: deps.authService,
      tablesService: deps.tablesService,
      checkoutRateLimit: deps.checkoutRateLimit,
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(deps.logger));
  return app;
}
