'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { API_ERROR_CODES, orderBalance } from '@resto/shared';
import type { Order, OrderStatus } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { OrderStatusBadge } from '@/components/common/OrderStatusBadge';
import { Button } from '@/components/ui/Button';
import { api, ApiError, queryKeys } from '@/lib/api-client';
import { formatMoney, minutesSince } from '@/lib/format';
import { localize } from '@/lib/localize';

import { RecordPaymentDialog } from './RecordPaymentDialog';

/** What the waiter does next; other statuses are in the kitchen's hands. */
const NEXT: Partial<Record<OrderStatus, 'SERVED' | 'COMPLETED'>> = {
  READY: 'SERVED',
  SERVED: 'COMPLETED',
};

/** Ready first (they are waiting at the pass), then served, then in the kitchen. */
const ORDER: OrderStatus[] = [
  'READY',
  'SERVED',
  'PREPARING',
  'ACCEPTED',
  'PLACED',
  'PENDING_PAYMENT',
];

export interface OrdersPanelProps {
  orders: readonly Order[];
  now: number;
}

export function OrdersPanel({ orders, now }: OrdersPanelProps) {
  const t = useTranslations('waiter.orders');
  const tPay = useTranslations('waiter.payments');
  const [paying, setPaying] = useState<Order | null>(null);
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OrderStatus }) =>
      api.orders.changeStatus(id, { status }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tables });
    },
  });

  const sorted = [...orders].sort(
    (a, b) =>
      ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
      (a.placedAt ?? a.createdAt).localeCompare(b.placedAt ?? b.createdAt),
  );

  if (sorted.length === 0) return <EmptyState title={t('empty')} />;

  return (
    <div className="flex flex-col gap-3">
      {change.isError ? (
        <p role="alert" className="text-sm text-danger">
          {change.error instanceof ApiError && change.error.code === API_ERROR_CODES.conflict
            ? t('changedMeanwhile')
            : tCommon('errors.generic')}
        </p>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {sorted.map((order) => {
          const next = NEXT[order.status];
          const busy = change.isPending && change.variables.id === order.id;
          return (
            <li
              key={order.id}
              className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-raised p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold">
                    #{order.number} · {t('table', { label: order.table.label })}
                  </p>
                  <p className="text-sm text-ink-muted tabular-nums">
                    {t('minutesAgo', {
                      minutes: minutesSince(order.placedAt ?? order.createdAt, now),
                    })}{' '}
                    · {formatMoney(order.total, order.currency, locale)}
                  </p>
                </div>
                <OrderStatusBadge status={order.status} />
              </div>
              <ul className="text-sm">
                {order.items.map((item) => (
                  <li key={item.id}>
                    {item.quantity} × {localize(item.name, locale)}
                    {item.modifiers.length > 0 ? (
                      <span className="text-ink-muted">
                        {' '}
                        (
                        {item.modifiers
                          .map((modifier) => localize(modifier.name, locale))
                          .join(', ')}
                        )
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                {orderBalance(order) === 0 ? (
                  <span className="font-semibold text-status-ready">{tPay('paid')}</span>
                ) : (
                  <>
                    <span className="tabular-nums">
                      {tPay('due', {
                        amount: formatMoney(orderBalance(order), order.currency, locale),
                      })}
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => setPaying(order)}>
                      {tPay('record')}
                    </Button>
                  </>
                )}
              </div>
              {next ? (
                <Button
                  size="lg"
                  variant={next === 'SERVED' ? 'primary' : 'secondary'}
                  disabled={busy}
                  onClick={() => change.mutate({ id: order.id, status: next })}
                >
                  {t(`actions.${next}`)}
                </Button>
              ) : (
                <p className="text-sm text-ink-muted">{t('inKitchen')}</p>
              )}
            </li>
          );
        })}
      </ul>
      {paying ? (
        <RecordPaymentDialog
          key={paying.id}
          order={orders.find((order) => order.id === paying.id) ?? paying}
          onClose={() => setPaying(null)}
        />
      ) : null}
    </div>
  );
}
