'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import type { AssistanceRequest } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { api, queryKeys } from '@/lib/api-client';
import { minutesSince } from '@/lib/format';

export interface RequestsPanelProps {
  requests: readonly AssistanceRequest[];
  now: number;
}

export function RequestsPanel({ requests, now }: RequestsPanelProps) {
  const t = useTranslations('waiter.requests');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'acknowledge' | 'resolve' }) =>
      action === 'acknowledge' ? api.service.acknowledge(id) : api.service.resolve(id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.requests }),
  });

  if (requests.length === 0) return <EmptyState title={t('empty')} />;

  return (
    <div className="flex flex-col gap-3">
      {act.isError ? (
        <p role="alert" className="text-sm text-danger">
          {tCommon('errors.generic')}
        </p>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {requests.map((request) => {
          const busy = act.isPending && act.variables.id === request.id;
          return (
            <li
              key={request.id}
              className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-raised p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold">
                    {t('table', { label: request.table.label })}
                  </p>
                  <p>{t(`types.${request.type}`)}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge tone={request.status === 'OPEN' ? 'new' : 'preparing'}>
                    {t(`status.${request.status === 'OPEN' ? 'OPEN' : 'ACKNOWLEDGED'}`)}
                  </Badge>
                  <span className="text-sm text-ink-muted tabular-nums">
                    {t('minutesAgo', { minutes: minutesSince(request.createdAt, now) })}
                  </span>
                </div>
              </div>
              {request.note ? <p className="text-ink-muted">“{request.note}”</p> : null}
              {request.handledBy ? (
                <p className="text-sm text-ink-muted">
                  {t('handledBy', { name: request.handledBy.name })}
                </p>
              ) : null}
              <div className="flex gap-2">
                {request.status === 'OPEN' ? (
                  <Button
                    size="lg"
                    className="flex-1"
                    disabled={busy}
                    onClick={() => act.mutate({ id: request.id, action: 'acknowledge' })}
                  >
                    {t('acknowledge')}
                  </Button>
                ) : null}
                <Button
                  size="lg"
                  variant="secondary"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => act.mutate({ id: request.id, action: 'resolve' })}
                >
                  {t('resolve')}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
