import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createTestApp } from '@/test/test-app';

describe('health routes', () => {
  it('reports liveness with the restaurant slug', async () => {
    const { app } = createTestApp();
    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', restaurant: 'test-bistro', version: 'test' });
  });

  it('reports 503 on readiness when the database is down', async () => {
    const { app } = createTestApp({ databaseUp: false });
    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(503);
  });

  it('returns the standard 404 shape for unknown routes', async () => {
    const { app } = createTestApp();
    const response = await request(app).get('/api/v1/nope');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });
});
