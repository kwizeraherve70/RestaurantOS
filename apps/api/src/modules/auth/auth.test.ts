import request from 'supertest';
import { describe, expect, it } from 'vitest';

import {
  createFakeAuthRepository,
  createTestApp,
  makeUser,
  TEST_JWT_SECRET,
  TEST_PASSWORD,
} from '@/test/test-app';

import { createAuthService } from './auth.service';

function sessionCookie(response: request.Response): string {
  const header = response.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((value) => value.startsWith('resto_session='));
  if (!cookie) throw new Error('No session cookie set');
  return cookie.split(';')[0] ?? '';
}

describe('POST /api/v1/auth/login', () => {
  it('logs in with valid credentials and sets an httpOnly session cookie', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'KITCHEN@test-bistro.test ', password: TEST_PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: 'user_kitchen',
        name: 'Test kitchen',
        email: 'kitchen@test-bistro.test',
        role: 'kitchen',
      },
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
    const rawCookie = (response.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(rawCookie).toMatch(/HttpOnly/);
    expect(rawCookie).toMatch(/SameSite=Lax/);
  });

  it('returns the same generic error for a wrong password and an unknown email', async () => {
    const { app } = createTestApp();
    const wrongPassword = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@test-bistro.test', password: 'nope' });
    const unknownEmail = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@test-bistro.test', password: 'nope' });

    for (const response of [wrongPassword, unknownEmail]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('rejects inactive staff', async () => {
    const { app } = createTestApp({ users: [makeUser('waiter', { active: false })] });
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'waiter@test-bistro.test', password: TEST_PASSWORD });
    expect(response.status).toBe(401);
  });

  it('validates the body with the shared schema', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects malformed JSON with the standard error shape', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/v1/auth/me', () => {
  it('returns 401 without a session', async () => {
    const { app } = createTestApp();
    const response = await request(app).get('/api/v1/auth/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('returns the current user from the cookie or a Bearer token', async () => {
    const { app, authService } = createTestApp();
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'manager@test-bistro.test', password: TEST_PASSWORD });

    const viaCookie = await request(app).get('/api/v1/auth/me').set('Cookie', sessionCookie(login));
    expect(viaCookie.status).toBe(200);
    expect(viaCookie.body.user.role).toBe('manager');

    const { token } = await authService.login({
      email: 'manager@test-bistro.test',
      password: TEST_PASSWORD,
    });
    const viaBearer = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(viaBearer.status).toBe(200);
  });

  it('rejects a session once the user is deactivated', async () => {
    const { app, users } = createTestApp();
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'waiter@test-bistro.test', password: TEST_PASSWORD });
    const waiter = users.get('user_waiter');
    if (waiter) waiter.active = false;

    const response = await request(app).get('/api/v1/auth/me').set('Cookie', sessionCookie(login));
    expect(response.status).toBe(401);
  });

  it('rejects tampered and foreign-instance tokens', async () => {
    const { app } = createTestApp();
    const tampered = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.jwt');
    expect(tampered.status).toBe(401);

    const otherInstance = createAuthService({
      repository: createFakeAuthRepository([makeUser('owner')]).repository,
      jwtSecret: TEST_JWT_SECRET,
      sessionTtlSeconds: 3600,
      audience: 'another-restaurant',
    });
    const { token } = await otherInstance.login({
      email: 'owner@test-bistro.test',
      password: TEST_PASSWORD,
    });
    const foreign = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(foreign.status).toBe(401);
  });

  it('rejects expired sessions', async () => {
    const { repository } = createFakeAuthRepository([makeUser('owner')]);
    let current = new Date('2026-12-02T10:00:00Z');
    const service = createAuthService({
      repository,
      jwtSecret: TEST_JWT_SECRET,
      sessionTtlSeconds: 60,
      audience: 'test-bistro',
      now: () => current,
    });
    const { token } = await service.login({
      email: 'owner@test-bistro.test',
      password: TEST_PASSWORD,
    });
    await expect(service.verifySession(token)).resolves.toMatchObject({ role: 'owner' });

    current = new Date('2026-12-02T10:02:00Z');
    await expect(service.verifySession(token)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('POST /api/v1/auth/logout', () => {
  it('clears the session cookie', async () => {
    const { app } = createTestApp();
    const response = await request(app).post('/api/v1/auth/logout');
    expect(response.status).toBe(204);
    const cookie = (response.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(cookie).toMatch(/^resto_session=;/);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});
