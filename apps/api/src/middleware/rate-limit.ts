import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';

import { API_ERROR_CODES } from '@resto/shared';
import type { ApiErrorResponse } from '@resto/shared';

/** Per-IP limiter for public endpoints. In-memory: one API process per instance. */
export function createRateLimit(options: { windowMs: number; limit: number }): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      const body: ApiErrorResponse = {
        error: { code: API_ERROR_CODES.rateLimited, message: 'Too many requests, try again later' },
      };
      res.status(429).json(body);
    },
  });
}
