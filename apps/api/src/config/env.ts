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
