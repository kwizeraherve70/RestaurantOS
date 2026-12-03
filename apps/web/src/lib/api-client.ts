import type { z } from 'zod';

import { API_ERROR_CODES, apiErrorResponseSchema, authSessionResponseSchema } from '@resto/shared';
import type { AuthSessionResponse, LoginRequest } from '@resto/shared';

/** Thrown for any non-2xx response or network failure. `code` matches API_ERROR_CODES. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const NETWORK_ERROR_CODE = 'NETWORK_ERROR';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
}

async function send(path: string, options: RequestOptions = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR_CODE, 'Network request failed');
  }
  if (!response.ok) {
    const json: unknown = await response.json().catch(() => null);
    const parsed = apiErrorResponseSchema.safeParse(json);
    throw parsed.success
      ? new ApiError(response.status, parsed.data.error.code, parsed.data.error.message)
      : new ApiError(response.status, API_ERROR_CODES.internal, response.statusText);
  }
  return response;
}

async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  options?: RequestOptions,
): Promise<z.infer<S>> {
  const response = await send(path, options);
  return schema.parse(await response.json());
}

/** Typed client for the Express API. The web app has no other data source. */
export const api = {
  auth: {
    login: (input: LoginRequest): Promise<AuthSessionResponse> =>
      request('/auth/login', authSessionResponseSchema, { method: 'POST', body: input }),
    me: (): Promise<AuthSessionResponse> => request('/auth/me', authSessionResponseSchema),
    logout: async (): Promise<void> => {
      await send('/auth/logout', { method: 'POST' });
    },
  },
};
