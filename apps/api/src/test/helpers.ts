import request from 'supertest';

import type { Role } from '@resto/shared';

import { FAKE_QR } from './fake-tables-repository';
import { TEST_PASSWORD } from './test-app';
import type { createTestApp } from './test-app';

type TestApp = ReturnType<typeof createTestApp>;

/** Scans a table's QR code and returns the `resto_guest=…` cookie pair. */
export async function seatGuest(testApp: TestApp, qrToken: string = FAKE_QR.t1): Promise<string> {
  const response = await request(testApp.app).post(`/api/v1/tables/by-token/${qrToken}/session`);
  const cookie = (response.headers['set-cookie'] as unknown as string[] | undefined)
    ?.find((value) => value.startsWith('resto_guest='))
    ?.split(';')[0];
  if (!cookie) throw new Error('Guest not seated');
  return cookie;
}

/** Signs in a seeded test user and returns the raw session token. */
export async function staffToken(testApp: TestApp, role: Role): Promise<string> {
  const { token } = await testApp.authService.login({
    email: `${role}@test-bistro.test`,
    password: TEST_PASSWORD,
  });
  return token;
}

export async function bearer(testApp: TestApp, role: Role): Promise<string> {
  return `Bearer ${await staffToken(testApp, role)}`;
}
