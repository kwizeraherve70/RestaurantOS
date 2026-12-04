'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { useRestaurant } from '@/features/guest/useRestaurant';
import { Link } from '@/i18n/navigation';
import { api, queryKeys } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';

const PAGE_SIZE = 50;

/** Logged assistant conversations, newest first, for review and prompt tuning. */
export function AiConversationList() {
  const t = useTranslations('admin.aiReview');
  const tCommon = useTranslations('common');
  const tForm = useTranslations('admin.form');
  const locale = useLocale() as Locale;
  const restaurant = useRestaurant();
  const timeZone = restaurant.data?.timezone ?? 'UTC';
  const [flaggedOnly, setFlaggedOnly] = useState(false);

  const list = useInfiniteQuery({
    queryKey: queryKeys.aiConversations,
    queryFn: ({ pageParam }) => api.ai.listConversations(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.conversations.length === PAGE_SIZE
        ? last.conversations.at(-1)?.lastMessageAt
        : undefined,
  });

  if (list.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (list.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{tCommon('errors.generic')}</p>
        <Button variant="secondary" onClick={() => void list.refetch()}>
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }

  const all = list.data.pages.flatMap((page) => page.conversations);
  const shown = flaggedOnly ? all.filter((item) => item.flaggedMessages > 0) : all;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>
          <p className="text-sm text-ink-muted">{t('subtitle')}</p>
        </div>
        <Switch checked={flaggedOnly} onChange={setFlaggedOnly} label={t('flaggedOnly')} />
      </div>
      {shown.length === 0 ? (
        <EmptyState title={flaggedOnly ? t('emptyFlagged') : t('empty')} />
      ) : (
        <div className="relative overflow-x-auto rounded-2xl border border-line bg-surface-raised">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-ink-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('lastMessage')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('table')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('language')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('messages')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('notes')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">{t('open')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((conversation) => (
                <tr key={conversation.id}>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    {formatDateTime(new Date(conversation.lastMessageAt), locale, timeZone)}
                  </td>
                  <td className="px-4 py-2 font-semibold">{conversation.table?.label ?? '—'}</td>
                  <td className="px-4 py-2">
                    {(['en', 'rw', 'fr'] as const).includes(conversation.locale as Locale)
                      ? tForm(`language.${conversation.locale as Locale}`)
                      : conversation.locale}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{conversation.userMessages}</td>
                  <td className="px-4 py-2">
                    <span className="flex flex-wrap gap-1">
                      {conversation.flaggedMessages > 0 ? (
                        <Badge tone="danger">
                          {t('flagged', { count: conversation.flaggedMessages })}
                        </Badge>
                      ) : null}
                      {conversation.handoffs > 0 ? (
                        <Badge tone="new">{t('handoffs', { count: conversation.handoffs })}</Badge>
                      ) : null}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Link
                      href={`/admin/ai/conversations/${conversation.id}`}
                      className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-brand hover:bg-line/50 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
                    >
                      {t('open')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('loadOlder')}
        </Button>
      ) : null}
    </div>
  );
}
