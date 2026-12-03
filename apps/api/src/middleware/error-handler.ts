import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

import { API_ERROR_CODES } from '@resto/shared';
import type { ApiErrorResponse } from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { Logger } from '@/lib/logger';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound('Route not found'));
};

function isBodyParseError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error as { type: unknown }).type === 'entity.parse.failed'
  );
}

/** Single place that turns errors into `{ error: { code, message } }`. */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, _next) => {
    let status: number;
    let body: ApiErrorResponse;

    if (error instanceof AppError) {
      status = error.httpStatus;
      body = { error: { code: error.code, message: error.message, details: error.details } };
    } else if (error instanceof ZodError) {
      status = 400;
      body = {
        error: {
          code: API_ERROR_CODES.validation,
          message: 'Request validation failed',
          details: error.issues.map((issue) => ({ path: issue.path, message: issue.message })),
        },
      };
    } else if (isBodyParseError(error)) {
      status = 400;
      body = { error: { code: API_ERROR_CODES.validation, message: 'Malformed JSON body' } };
    } else {
      logger.error({ err: error }, 'Unhandled error');
      status = 500;
      body = { error: { code: API_ERROR_CODES.internal, message: 'Something went wrong' } };
    }

    res.status(status).json(body);
  };
}
