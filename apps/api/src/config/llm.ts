import type { LlmSettings } from '@resto/ai';

import type { Env } from './env';

/** Maps env to provider settings; a provider without an API key is left out. */
export function llmSettingsFromEnv(env: Env): LlmSettings {
  return {
    primary: env.LLM_PRIMARY,
    timeoutMs: env.LLM_TIMEOUT_MS,
    ...(env.GROQ_API_KEY ? { groq: { apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL } } : {}),
    ...(env.ANTHROPIC_API_KEY
      ? {
          anthropic: {
            apiKey: env.ANTHROPIC_API_KEY,
            model: env.ANTHROPIC_MODEL,
            effort: env.ANTHROPIC_EFFORT,
          },
        }
      : {}),
  };
}
