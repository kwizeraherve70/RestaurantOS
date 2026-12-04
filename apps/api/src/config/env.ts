import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Unset and empty (`KEY=` in .env) both mean "not configured". */
const optionalString = z
  .string()
  .optional()
  .transform((value) => (value?.trim() ? value.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().max(72).default(12),
  COOKIE_SECURE: booleanString.default(true),
  RESTAURANT_CONFIG_PATH: z.string().min(1),
  /** Number of reverse proxies in front of the API (Caddy / Next.js dev proxy). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_VERSION: z.string().default('0.0.0-dev'),

  // AI assistant. With both keys set, LLM_PRIMARY answers and the other provider is the backup;
  // with one key, that provider is used alone; with none, the assistant is off.
  LLM_PRIMARY: z.enum(['groq', 'anthropic']).default('groq'),
  GROQ_API_KEY: optionalString,
  GROQ_MODEL: z.string().min(1).default('openai/gpt-oss-120b'),
  ANTHROPIC_API_KEY: optionalString,
  ANTHROPIC_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  /** Per-attempt timeout, so a stuck primary still leaves time for the backup. */
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),

  /** Origin guests use (e.g. https://bistro.example); payment gateways send guests back here. */
  PUBLIC_WEB_URL: z.url().default('http://localhost:3000'),

  // Online payments (Dodo Payments). All of API key, webhook key and product id are needed;
  // otherwise online payment is off and every order is paid at the table.
  DODO_PAYMENTS_API_KEY: optionalString,
  DODO_PAYMENTS_WEBHOOK_KEY: optionalString,
  DODO_PAYMENTS_ENVIRONMENT: z.enum(['test_mode', 'live_mode']).default('test_mode'),
  /** One-time product with "Pay What You Want" on; each checkout sets the amount. */
  DODO_PRODUCT_ID: optionalString,
  /** The product's currency (Pay What You Want needs USD, EUR or GBP). */
  DODO_CHARGE_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('USD'),
  /** Restaurant-currency units per 1 charge-currency unit, e.g. 1450 (RWF per USD). */
  DODO_EXCHANGE_RATE: z.coerce.number().positive().optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Parses process env once at boot; a bad value stops the process with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
