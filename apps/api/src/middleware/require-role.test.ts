import express from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { ROLES } from '@resto/shared';
import type { Role } from '@resto/shared';

import { createTestApp, TEST_PASSWORD } from '@/test/test-app';

import { createErrorHandler } from './error-handler';
import { requireAuth } from './require-auth';
import { requireRole } from './require-role';

/** Mirrors how module routers will guard their routes. */
function buildGuardedApp() {
  const { authService } = createTestApp();
  const app = express();
  app.use(
    '/kitchen',
    requireAuth(authService),
    requireRole('kitchen', 'manager', 'owner'),
    (_req, res) => {
      res.json({ ok: true });
    },
  );
  app.use('/admin', requireAuth(authService), requireRole('manager', 'owner'), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(createErrorHandler(pino({ level: 'silent' })));
  return { app, authService };
}

const access: Record<'/kitchen' | '/admin', Role[]> = {
  '/kitchen': ['kitchen', 'manager', 'owner'],
  '/admin': ['manager', 'owner'],
};

describe('requireRole', () => {
  const { app, authService } = buildGuardedApp();

  for (const [path, allowed] of Object.entries(access)) {
    for (const role of ROLES) {
      const expected = allowed.includes(role) ? 200 : 403;
      it(`${role} → ${path} = ${expected}`, async () => {
        const { token } = await authService.login({
          email: `${role}@test-bistro.test`,
          password: TEST_PASSWORD,
        });
        const response = await request(app).get(path).set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(expected);
        if (expected === 403) expect(response.body.error.code).toBe('FORBIDDEN');
      });
    }

    it(`anonymous → ${path} = 401`, async () => {
      const response = await request(app).get(path);
      expect(response.status).toBe(401);
    });
  }
});
