'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { AssistanceRequest, Order, StaffTable } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { api, ApiError, queryKeys } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { minutesSince } from '@/lib/format';

export interface TablesPanelProps {
  tables: readonly StaffTable[];
  orders: readonly Order[];
  requests: readonly AssistanceRequest[];
  myId: string;
  now: number;
}

export function TablesPanel({ tables, orders, requests, myId, now }: TablesPanelProps) {
  const t = useTranslations('waiter.tables');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const close = useMutation({
    mutationFn: (tableId: string) => api.tables.closeSession(tableId),
    onSuccess: () => setError(null),
    onError: (failure) => {
      const unfinished =
        failure instanceof ApiError &&
        typeof failure.details === 'object' &&
        failure.details !== null &&
        'unfinishedOrders' in failure.details
          ? Number(failure.details.unfinishedOrders)
          : null;
      setError(unfinished ? t('closeBlocked', { count: unfinished }) : tCommon('errors.generic'));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tables });
      void queryClient.invalidateQueries({ queryKey: queryKeys.requests });
    },
  });

  const active = tables.filter((table) => table.active);
  if (active.length === 0) return <EmptyState title={t('empty')} />;

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {active.map((table) => {
          const session = table.openSession;
          const tableOrders = session
            ? orders.filter((order) => order.tableSessionId === session.id)
            : [];
          const ready = tableOrders.filter((order) => order.status === 'READY').length;
          const waiting = requests.filter((request) => request.table.id === table.id).length;
          const mine = table.assignedWaiter?.id === myId;
          return (
            <li
              key={table.id}
              className={cn(
                'flex flex-col gap-2 rounded-2xl border-2 bg-surface-raised p-3',
                session ? 'border-brand' : 'border-line',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xl font-semibold">{table.label}</p>
                {mine ? <Badge tone="brand">{t('mine')}</Badge> : null}
              </div>
              {table.zone ? <p className="text-sm text-ink-muted">{table.zone}</p> : null}
              <p className="text-sm">
                {session
                  ? t('seatedFor', { minutes: minutesSince(session.openedAt, now) })
                  : t('free')}
              </p>
              {table.assignedWaiter && !mine ? (
                <p className="text-xs text-ink-muted">{table.assignedWaiter.name}</p>
              ) : null}
              <div className="flex flex-wrap gap-1">
                {tableOrders.length > 0 ? (
                  <Badge>{t('orders', { count: tableOrders.length })}</Badge>
                ) : null}
                {ready > 0 ? <Badge tone="ready">{t('ready', { count: ready })}</Badge> : null}
                {waiting > 0 ? <Badge tone="new">{t('requests', { count: waiting })}</Badge> : null}
              </div>
              {session ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-auto"
                  disabled={close.isPending}
                  onClick={() => {
                    if (window.confirm(t('closeConfirm', { label: table.label })))
                      close.mutate(table.id);
                  }}
                >
                  {t('close')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
