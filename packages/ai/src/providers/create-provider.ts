import { createAnthropicProvider, type AnthropicEffort } from './anthropic';
import { createFallbackProvider, type FallbackProviderOptions } from './fallback';
import { createGroqProvider } from './groq';
import type { LlmProvider, LlmProviderName } from './types';

export interface LlmSettings {
  /** Which provider takes requests first; the other (if configured) is the backup. */
  primary: LlmProviderName;
  groq?: { apiKey: string; model: string };
  anthropic?: { apiKey: string; model: string; effort?: AnthropicEffort };
  /** Per-attempt timeout; kept short so a stuck primary still leaves time for the backup. */
  timeoutMs?: number;
}

/**
 * Builds the instance's provider: primary with the other as backup when both have keys,
 * whichever one has a key otherwise, or `null` when none does (the assistant is then off).
 */
export function createLlmProvider(
  settings: LlmSettings,
  hooks: Pick<FallbackProviderOptions, 'onFallback'> = {},
): LlmProvider | null {
  const built: Partial<Record<LlmProviderName, LlmProvider>> = {};
  if (settings.groq) {
    built.groq = createGroqProvider({ ...settings.groq, timeoutMs: settings.timeoutMs });
  }
  if (settings.anthropic) {
    built.anthropic = createAnthropicProvider({
      ...settings.anthropic,
      timeoutMs: settings.timeoutMs,
    });
  }

  const primary = built[settings.primary];
  const backup = built[settings.primary === 'groq' ? 'anthropic' : 'groq'];
  if (primary && backup) return createFallbackProvider({ primary, backup, ...hooks });
  return primary ?? backup ?? null;
}
