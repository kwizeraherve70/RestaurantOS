import { API_ERROR_CODES } from '@resto/shared';
import type { ApiErrorCode } from '@resto/shared';

/** The only error type services throw on purpose. Rendered by the error middleware. */
export class AppError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly httpStatus: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static unauthenticated(message = 'Authentication required'): AppError {
    return new AppError(API_ERROR_CODES.unauthenticated, 401, message);
  }

  static forbidden(message = 'You do not have access to this resource'): AppError {
    return new AppError(API_ERROR_CODES.forbidden, 403, message);
  }

  static notFound(message = 'Not found'): AppError {
    return new AppError(API_ERROR_CODES.notFound, 404, message);
  }
}
