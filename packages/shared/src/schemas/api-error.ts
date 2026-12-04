import { z } from 'zod';

/** Every API error response has this shape. */
export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

/** Stable error codes the web app can translate. */
export const API_ERROR_CODES = {
  validation: 'VALIDATION_ERROR',
  unauthenticated: 'UNAUTHENTICATED',
  invalidCredentials: 'INVALID_CREDENTIALS',
  forbidden: 'FORBIDDEN',
  notFound: 'NOT_FOUND',
  conflict: 'CONFLICT',
  /** An item or option in the order is sold out or no longer on the menu; details name it. */
  itemUnavailable: 'ITEM_UNAVAILABLE',
  rateLimited: 'RATE_LIMITED',
  /** The assistant is switched off, has no provider key, or every provider failed. */
  aiUnavailable: 'AI_UNAVAILABLE',
  /** The table session used up its assistant messages. */
  aiLimitReached: 'AI_LIMIT_REACHED',
  /** The assistant is still answering the previous message of this conversation. */
  aiBusy: 'AI_BUSY',
  /** Online payment is off, not configured, or the gateway failed to start a checkout. */
  paymentUnavailable: 'PAYMENT_UNAVAILABLE',
  /** The order has nothing left to pay. */
  nothingToPay: 'NOTHING_TO_PAY',
  internal: 'INTERNAL_ERROR',
} as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES];
