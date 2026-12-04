import {
  LlmProviderError,
  type LlmChatRequest,
  type LlmChatResult,
  type LlmProvider,
} from './types';

export interface FallbackProviderOptions {
  primary: LlmProvider;
  backup: LlmProvider;
  /** Called when the primary failed and the backup is taking the request (for logs/metrics). */
  onFallback?: (error: LlmProviderError, from: LlmProvider, to: LlmProvider) => void;
}

/**
 * Sends each request to the primary; if it fails with a provider error, the same request goes
 * to the backup. Works per request, so one conversation can mix both (each adapter rebuilds
 * the neutral history in its own format). Aborts and programming errors are not retried.
 */
export function createFallbackProvider(options: FallbackProviderOptions): LlmProvider {
  const { primary, backup, onFallback } = options;
  return {
    label: `${primary.label}→${backup.label}`,
    async chat(request: LlmChatRequest): Promise<LlmChatResult> {
      try {
        return await primary.chat(request);
      } catch (error) {
        if (!(error instanceof LlmProviderError) || request.signal?.aborted) throw error;
        onFallback?.(error, primary, backup);
        return backup.chat(request);
      }
    },
  };
}
