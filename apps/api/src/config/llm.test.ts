import { describe, expect, it } from 'vitest';

import { createLlmProvider } from '@resto/ai';

import { loadEnv } from './env';
import { llmSettingsFromEnv } from './llm';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  RESTAURANT_CONFIG_PATH: './config.json',
};

describe('llmSettingsFromEnv', () => {
  it('defaults to Groq first, Claude Haiku 5.5 at low effort as backup', () => {
    const settings = llmSettingsFromEnv(
      loadEnv({ ...base, GROQ_API_KEY: 'gsk_test', ANTHROPIC_API_KEY: 'sk-ant-test' }),
    );
    expect(settings).toEqual({
      primary: 'groq',
      timeoutMs: 15_000,
      groq: { apiKey: 'gsk_test', model: 'openai/gpt-oss-120b' },
      anthropic: { apiKey: 'sk-ant-test', model: 'claude-haiku-5-5', effort: 'low' },
    });
    expect(createLlmProvider(settings)?.label).toBe(
      'groq:openai/gpt-oss-120b→anthropic:claude-haiku-5-5',
    );
  });

  it('treats empty keys as unset, so the assistant is off without keys', () => {
    const settings = llmSettingsFromEnv(
      loadEnv({ ...base, GROQ_API_KEY: '', ANTHROPIC_API_KEY: ' ' }),
    );
    expect(settings.groq).toBeUndefined();
    expect(settings.anthropic).toBeUndefined();
    expect(createLlmProvider(settings)).toBeNull();
  });

  it('rejects an unknown primary provider', () => {
    expect(() => loadEnv({ ...base, LLM_PRIMARY: 'openai' })).toThrow(/LLM_PRIMARY/);
  });
});
