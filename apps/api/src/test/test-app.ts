import bcrypt from 'bcryptjs';
import { pino } from 'pino';

import type { RestaurantConfig, Role } from '@resto/shared';

import { createApp } from '@/app';
import type { AuthRepository, AuthUserRecord } from '@/modules/auth/auth.repository';
import { createAuthService } from '@/modules/auth/auth.service';
import { createMenuService } from '@/modules/menu/menu.service';
import { createTablesService } from '@/modules/tables/tables.service';
import { createRecordingPublisher } from '@/realtime/publisher';

import { createFakeMenuRepository } from './fake-menu-repository';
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
  };
  return { repository, users };
}

export function createTestApp(
  options: {
    users?: AuthUserRecord[];
    databaseUp?: boolean;
    guestRateLimit?: { windowMs: number; limit: number };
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
  let qrCounter = 0;
  const tablesService = createTablesService({
    repository: tables.repository,
    staff: authService,
    generateQrToken: () => `rotated-qr-token-${String(++qrCounter).padStart(8, '0')}`,
  });
  const app = createApp({
    restaurantConfig: testRestaurantConfig,
    authService,
    menuService,
    tablesService,
    guestRateLimit: options.guestRateLimit,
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
    menuState: menu.state,
    tablesState: tables.state,
    publisher,
  };
}
