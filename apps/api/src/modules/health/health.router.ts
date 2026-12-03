import { Router } from 'express';

import type { HealthResponse } from '@resto/shared';

import type { Logger } from '@/lib/logger';

export interface HealthRouterOptions {
  restaurant: string;
  version: string;
  checkDatabase: () => Promise<void>;
  logger: Logger;
}

/** Liveness (`/health`) and readiness (`/health/ready`, checks the database) for uptime checks. */
export function createHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();
  const body: HealthResponse = {
    status: 'ok',
    restaurant: options.restaurant,
    version: options.version,
  };

  router.get('/', (_req, res) => {
    res.json(body);
  });

  router.get('/ready', async (_req, res) => {
    try {
      await options.checkDatabase();
      res.json(body);
    } catch (error) {
      options.logger.warn({ err: error }, 'Readiness check failed');
      res.status(503).json({ status: 'unavailable', restaurant: options.restaurant });
    }
  });

  return router;
}
