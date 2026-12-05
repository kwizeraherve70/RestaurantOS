import bcrypt from 'bcryptjs';
import { pino } from 'pino';

import type { LlmProvider } from '@resto/ai';
import type {
  OpeningHours,
  PaymentMode,
  PricingSettings,
  RestaurantConfig,
  Role,
} from '@resto/shared';

import { createApp } from '@/app';
import { createAiService } from '@/modules/ai/ai.service';
import type { AuthRepository, AuthUserRecord } from '@/modules/auth/auth.repository';
import type { SettingsAuditEntry } from '@/modules/restaurant/restaurant.repository';
import { createAuthService } from '@/modules/auth/auth.service';
import { createStaffService } from '@/modules/auth/staff.service';
import { createMenuService } from '@/modules/menu/menu.service';
import { createOrdersService } from '@/modules/orders/orders.service';
import { createPaymentsService } from '@/modules/payments/payments.service';
import { createRestaurantService } from '@/modules/restaurant/restaurant.service';
import { createServiceService } from '@/modules/service/service.service';
import { createTablesService } from '@/modules/tables/tables.service';
import { createRecordingPublisher } from '@/realtime/publisher';

import { createFakeAiRepository } from './fake-ai-repository';
import { createFakeMenuRepository } from './fake-menu-repository';
import { createFakeOrdersRepository } from './fake-orders-repository';
import { createFakePaymentGateway } from './fake-payment-gateway';
import { createFakePaymentsRepository } from './fake-payments-repository';
import { createFakeServiceRepository } from './fake-service-repository';
import { createFakeStaffRepository } from './fake-staff-repository';
import { createFakeTablesRepository, seedFakeTables } from './fake-tables-repository';

export const TEST_PASSWORD = 'correct horse battery staple';
export const TEST_JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';

export const testRestaurantConfig: RestaurantConfig = {
  slug: 'test-bistro',
  name: 'Test Bistro',
  currency: 'RWF',
  timezone: 'Africa/Kigali',
  locales: { default: 'en', enabled: ['en', 'rw', 'fr'] },
  branding: {
    logo: null,
    colors: {
      brand: '#B4462B',
      brandStrong: '#93361F',
      brandContrast: '#FFFFFF',
      accent: '#E9A23B',
    },
    fonts: { display: 'Fraunces' },
  },
  ordering: { paymentMode: 'PAY_AFTER' },
  features: { aiAssistant: false, onlinePayments: false },
};

const passwordHash = bcrypt.hashSync(TEST_PASSWORD, 4);

export function makeUser(role: Role, overrides: Partial<AuthUserRecord> = {}): AuthUserRecord {
  return {
    id: `user_${role}`,
    name: `Test ${role}`,
    email: `${role}@test-bistro.test`,
    role,
    active: true,
    passwordHash,
    passwordChangedAt: null,
    ...overrides,
  };
}

/** In-memory repository; mutate `users` to simulate deactivation or role changes. */
export function createFakeAuthRepository(initial: AuthUserRecord[]) {
  const users = new Map(initial.map((user) => [user.id, user]));
  const repository: AuthRepository = {
    findByEmail: async (email) => [...users.values()].find((user) => user.email === email) ?? null,
    findById: async (id) => users.get(id) ?? null,
    recordLogin: async () => undefined,
    listActive: async (role) =>
      [...users.values()]
        .filter((user) => user.active && (role === undefined || user.role === role))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ id, name, role: userRole }) => ({ id, name, role: userRole })),
  };
  return { repository, users };
}

export function createTestApp(
  options: {
    users?: AuthUserRecord[];
    databaseUp?: boolean;
    guestRateLimit?: { windowMs: number; limit: number };
    placeOrderRateLimit?: { windowMs: number; limit: number };
    assistanceRateLimit?: { windowMs: number; limit: number };
    pricing?: PricingSettings;
    paymentMode?: PaymentMode;
    onlinePayments?: boolean;
    /** The LLM the assistant uses; omitted = no key configured (assistant off). */
    llmProvider?: LlmProvider | null;
    /** Installation-level `features.aiAssistant` (default on when a provider is given). */
    aiFeature?: boolean;
    chatRateLimit?: { windowMs: number; limit: number };
    maxModelCalls?: number;
    /** Configure the (fake) online payment gateway; default none. */
    paymentGateway?: boolean;
    checkoutRateLimit?: { windowMs: number; limit: number };
    now?: () => Date;
    /** Clock of the staff service (password resets); real time by default, like logins. */
    staffNow?: () => Date;
  } = {},
) {
  const fake = createFakeAuthRepository(
    options.users ?? [
      makeUser('owner'),
      makeUser('manager'),
      makeUser('kitchen'),
      makeUser('waiter'),
    ],
  );
  const authService = createAuthService({
    repository: fake.repository,
    jwtSecret: TEST_JWT_SECRET,
    sessionTtlSeconds: 3600,
    audience: testRestaurantConfig.slug,
  });
  const publisher = createRecordingPublisher();
  const menu = createFakeMenuRepository();
  const menuService = createMenuService({
    repository: menu.repository,
    publisher,
    currency: testRestaurantConfig.currency,
  });
  const tables = createFakeTablesRepository(
    seedFakeTables(new Map([...fake.users.values()].map((user) => [user.id, user.name]))),
  );
  const orders = createFakeOrdersRepository((tableId) => {
    const table = tables.state.tables.get(tableId);
    return { label: table?.label ?? '?', assignedWaiterId: table?.assignedWaiterId ?? null };
  });
  const settings: {
    pricing: PricingSettings;
    openingHours: OpeningHours | null;
    audit: SettingsAuditEntry[];
  } = {
    pricing: options.pricing ?? { taxRateBps: 0, serviceChargeBps: 0, pricesIncludeTax: true },
    openingHours: null,
    audit: [],
  };
  const gateway = options.paymentGateway ? createFakePaymentGateway() : null;
  const onlinePayments = (options.onlinePayments ?? false) && gateway !== null;
  const restaurantService = createRestaurantService(
    {
      findPricingSettings: async () => ({ ...settings.pricing }),
      findSettings: async () => ({
        pricing: { ...settings.pricing },
        openingHours: structuredClone(settings.openingHours),
      }),
      async updateSettings({ openingHours, ...pricing }, audit) {
        settings.pricing = { ...settings.pricing, ...pricing };
        if (openingHours !== undefined) settings.openingHours = openingHours;
        settings.audit.push(audit);
        return {
          pricing: { ...settings.pricing },
          openingHours: structuredClone(settings.openingHours),
        };
      },
    },
    {
      ...testRestaurantConfig,
      ordering: { paymentMode: options.paymentMode ?? 'PAY_AFTER' },
      features: {
        ...testRestaurantConfig.features,
        onlinePayments: options.onlinePayments ?? false,
      },
    },
    { onlinePayments },
  );
  const ordersService = createOrdersService({
    repository: orders.repository,
    menu: menuService,
    pricing: restaurantService,
    publisher,
    currency: testRestaurantConfig.currency,
    paymentMode: options.paymentMode ?? 'PAY_AFTER',
    onlinePayments,
    now: () => new Date('2026-12-03T12:30:00Z'),
  });
  const now = options.now ?? (() => new Date('2026-12-03T12:45:00Z'));
  const payments = createFakePaymentsRepository({
    orders: orders.state.orders,
    waiterOfTable: (tableId) => tables.state.tables.get(tableId)?.assignedWaiterId ?? null,
    staffName: (id) => fake.users.get(id)?.name ?? '?',
    now,
  });
  const paymentsService = createPaymentsService({
    repository: payments.repository,
    orders: ordersService,
    publisher,
    gateway: gateway?.gateway ?? null,
    onlinePaymentsFeature: options.onlinePayments ?? false,
    publicWebUrl: 'https://bistro.test',
    logger: pino({ level: 'silent' }),
    now,
  });
  let qrCounter = 0;
  const tablesService = createTablesService({
    repository: tables.repository,
    staff: authService,
    orders: ordersService,
    generateQrToken: () => `rotated-qr-token-${String(++qrCounter).padStart(8, '0')}`,
  });
  const staff = createFakeStaffRepository(
    fake.users,
    (userId) =>
      [...tables.state.tables.values()].filter((table) => table.assignedWaiterId === userId).length,
  );
  const staffService = createStaffService({
    repository: staff.repository,
    floor: tablesService,
    hashCost: 4,
    now: options.staffNow,
  });
  const service = createFakeServiceRepository({
    tableInfo: (tableId) => {
      const table = tables.state.tables.get(tableId);
      return { label: table?.label ?? '?', assignedWaiterId: table?.assignedWaiterId ?? null };
    },
    sessionOpen: (sessionId) => tables.state.sessions.get(sessionId)?.status === 'OPEN',
    staffName: (id) => fake.users.get(id)?.name ?? '?',
  });
  const serviceService = createServiceService({
    repository: service.repository,
    publisher,
    now: () => new Date('2026-12-03T12:40:00Z'),
  });
  const ai = createFakeAiRepository({
    tableOfSession: (sessionId) => {
      const session = tables.state.sessions.get(sessionId);
      const table = session ? tables.state.tables.get(session.tableId) : undefined;
      return table ? { id: table.id, label: table.label } : null;
    },
  });
  const aiService = createAiService({
    repository: ai.repository,
    provider: options.llmProvider ?? null,
    providerOrder: options.llmProvider ? ['groq'] : [],
    menu: menuService,
    pricing: restaurantService,
    handoff: serviceService,
    restaurant: {
      name: testRestaurantConfig.name,
      currency: testRestaurantConfig.currency,
      featureEnabled: options.aiFeature ?? Boolean(options.llmProvider),
    },
    logger: pino({ level: 'silent' }),
    maxModelCalls: options.maxModelCalls,
  });
  const app = createApp({
    restaurantConfig: testRestaurantConfig,
    authService,
    staffService,
    menuService,
    tablesService,
    ordersService,
    serviceService,
    restaurantService,
    aiService,
    paymentsService,
    checkoutRateLimit: options.checkoutRateLimit,
    chatRateLimit: options.chatRateLimit,
    guestRateLimit: options.guestRateLimit,
    placeOrderRateLimit: options.placeOrderRateLimit,
    assistanceRateLimit: options.assistanceRateLimit,
    checkDatabase: async () => {
      if (options.databaseUp === false) throw new Error('db down');
    },
    logger: pino({ level: 'silent' }),
    version: 'test',
    cookieSecure: false,
    trustProxy: 0,
  });
  return {
    app,
    authService,
    users: fake.users,
    staffState: staff.state,
    settingsState: settings,
    menuState: menu.state,
    tablesState: tables.state,
    ordersState: orders.state,
    serviceState: service.state,
    aiState: ai.state,
    paymentsState: payments.state,
    gatewayState: gateway?.state ?? null,
    tablesService,
    publisher,
  };
}
