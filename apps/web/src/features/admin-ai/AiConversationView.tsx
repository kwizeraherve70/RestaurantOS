'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';

import type { AiLogMessage, Locale } from '@resto/shared';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useRestaurant } from '@/features/guest/useRestaurant';
import { Link } from '@/i18n/navigation';
import { api, ApiError, queryKeys } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatDateTime, formatTime } from '@/lib/format';

export interface AiConversationViewProps {
  conversationId: string;
}

/** Pretty JSON for tool arguments and results; falls back to the raw text. */
function pretty(value: unknown): string {
  try {
    return JSON.stringify(typeof value === 'string' ? JSON.parse(value) : value, null, 2);
  } catch {
    return String(value);
  }
}

/** One logged conversation: what the guest saw, plus every tool call behind each reply. */
export function AiConversationView({ conversationId }: AiConversationViewProps) {
  const t = useTranslations('admin.aiReview');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const restaurant = useRestaurant();
  const timeZone = restaurant.data?.timezone ?? 'UTC';
  const detail = useQuery({
    queryKey: queryKeys.aiConversation(conversationId),
    queryFn: () => api.ai.getConversation(conversationId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  const back = (
    <Link
      href="/admin/ai/conversations"
      className="text-sm font-medium text-brand underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
    >
      {t('back')}
    </Link>
  );

  if (detail.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (detail.error) {
    const missing = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{missing ? t('notFound') : tCommon('errors.generic')}</p>
        {missing ? (
          back
        ) : (
          <Button variant="secondary" onClick={() => void detail.refetch()}>
            {tCommon('actions.retry')}
          </Button>
        )}
      </div>
    );
  }

  const conversation = detail.data;
  const tokens = conversation.messages.reduce(
    (sum, message) => ({
      input: sum.input + (message.inputTokens ?? 0),
      output: sum.output + (message.outputTokens ?? 0),
    }),
    { input: 0, output: 0 },
  );

  return (
    <div className="flex flex-col gap-6">
      {back}
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-2xl font-semibold">
          {t('detailTitle', { table: conversation.table?.label ?? '—' })}
        </h2>
        <p className="text-sm text-ink-muted">
          {formatDateTime(new Date(conversation.createdAt), locale, timeZone)} ·{' '}
          {t('promptVersion', { version: conversation.promptVersion ?? '—' })} ·{' '}
          {t('tokens', { input: tokens.input, output: tokens.output })}
        </p>
      </div>
      <ol className="flex flex-col gap-3">
        {conversation.messages.map((message) => (
          <LogEntry
            key={message.id}
            message={message}
            time={formatTime(new Date(message.createdAt), locale, timeZone)}
          />
        ))}
      </ol>
    </div>
  );
}

function LogEntry({ message, time }: { message: AiLogMessage; time: string }) {
  const t = useTranslations('admin.aiReview');
  const flagged = message.flags.length > 0;

  if (message.role === 'tool') {
    return (
      <li className="ml-6">
        <details className="rounded-xl border border-line bg-surface px-3 py-2 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2">
            <span className="font-medium">
              {t('toolResult', { name: message.toolName ?? '?' })}
            </span>
            {message.isError ? <Badge tone="danger">{t('toolError')}</Badge> : null}
          </summary>
          <pre className="mt-2 max-h-80 overflow-auto text-xs whitespace-pre-wrap">
            {pretty(message.content)}
          </pre>
        </details>
      </li>
    );
  }

  const isUser = message.role === 'user';
  return (
    <li
      className={cn(
        'flex flex-col gap-2 rounded-2xl border p-4',
        isUser ? 'border-line bg-surface' : 'border-line bg-surface-raised',
        flagged && 'border-danger',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="font-semibold tracking-wide uppercase">
          {isUser ? t('roleGuest') : t('roleAssistant')}
        </span>
        <span className="tabular-nums">
          {time}
          {message.provider ? ` · ${message.provider}/${message.model ?? '?'}` : ''}
          {message.outputTokens !== null
            ? ` · ${t('tokens', { input: message.inputTokens ?? 0, output: message.outputTokens })}`
            : ''}
        </span>
      </div>
      {message.content ? <p className="whitespace-pre-line">{message.content}</p> : null}
      {message.toolCalls.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {message.toolCalls.map((call, index) => (
            <li key={index} className="rounded-lg bg-surface px-3 py-2">
              <span className="font-medium">{t('toolCall', { name: call.name })}</span>
              <pre className="mt-1 overflow-auto text-xs whitespace-pre-wrap">
                {pretty(call.input)}
              </pre>
            </li>
          ))}
        </ul>
      ) : null}
      {message.proposals.length > 0 ? (
        <p className="text-sm text-ink-muted">
          {t('proposals', {
            list: message.proposals
              .map((proposal) =>
                proposal.action === 'add'
                  ? `+${proposal.line.quantity} ${proposal.itemName}`
                  : `−${proposal.quantity} ${proposal.itemName}`,
              )
              .join(', '),
          })}
        </p>
      ) : null}
      {flagged ? (
        <ul className="flex flex-wrap gap-1">
          {message.flags.map((flag) => {
            const [kind, value] = flag.split(':');
            const label =
              kind === 'price_not_from_tools'
                ? t('flags.priceNotFromTools', { amount: value ?? '' })
                : kind === 'fallback_reply'
                  ? t('flags.fallbackReply')
                  : kind === 'step_limit'
                    ? t('flags.stepLimit')
                    : flag;
            return (
              <li key={flag}>
                <Badge tone="danger">{label}</Badge>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}
