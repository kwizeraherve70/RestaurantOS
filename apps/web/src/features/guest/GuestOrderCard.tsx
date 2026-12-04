'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';

import type { Order, OrderStatus } from '@resto/shared';

import { OrderStatusBadge } from '@/components/common/OrderStatusBadge';
import { Button } from '@/components/ui/Button';
import { GuestPaymentSection } from '@/features/payments/GuestPaymentSection';
import { api, queryKeys } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatMoney, formatTime } from '@/lib/format';
import { localize } from '@/lib/localize';

import { useRestaurant } from './useRestaurant';

const STEPS = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
] as const satisfies readonly OrderStatus[];

function stepIndex(status: OrderStatus): number {
  if (status === 'COMPLETED') return STEPS.length;
  return STEPS.indexOf(status as (typeof STEPS)[number]);
}

export interface GuestOrderCardProps {
  order: Order;
}

export function GuestOrderCard({ order }: GuestOrderCardProps) {
  const t = useTranslations('customer.orders');
  const tStatus = useTranslations('common.orderStatus');
  const locale = useLocale();
  const restaurant = useRestaurant();
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => api.orders.cancelMine(order.id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.guestOrders }),
  });
  const current = stepIndex(order.status);
  const timeZone = restaurant.data?.timezone ?? 'Africa/Kigali';

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-raised p-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">
          {t('orderNumber', { number: order.number })}{' '}
          <span className="ml-2 text-sm font-normal text-ink-muted">
            {formatTime(new Date(order.createdAt), locale, timeZone)}
          </span>
        </h2>
        <OrderStatusBadge status={order.status} />
      </header>

      {order.status === 'CANCELLED' ? (
        <p className="text-sm text-danger">{order.cancelReason ?? t('cancelled')}</p>
      ) : order.status === 'PENDING_PAYMENT' ? null : (
        <ol className="grid grid-cols-5 gap-1" aria-label={t('progress')}>
          {STEPS.map((step, index) => (
            <li key={step} className="flex flex-col gap-1">
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 rounded-full',
                  index <= current ? 'bg-status-ready' : 'bg-line',
                )}
              />
              <span
                className={cn(
                  'text-xs',
                  index === current ? 'font-semibold text-ink' : 'text-ink-muted',
                )}
                aria-current={index === current ? 'step' : undefined}
              >
                {tStatus(step)}
              </span>
            </li>
          ))}
        </ol>
      )}

      <ul className="flex flex-col gap-1 text-sm">
        {order.items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span>
              {item.quantity} × {localize(item.name, locale)}
              {item.modifiers.length > 0 ? (
                <span className="text-ink-muted">
                  {' '}
                  ({item.modifiers.map((modifier) => localize(modifier.name, locale)).join(', ')})
                </span>
              ) : null}
            </span>
            <span className="tabular-nums">
              {formatMoney(item.lineTotal, order.currency, locale)}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between border-t border-line pt-2 font-semibold tabular-nums">
        <span>{t('total')}</span>
        <span>{formatMoney(order.total, order.currency, locale)}</span>
      </p>

      <GuestPaymentSection order={order} />

      {(order.status === 'PLACED' || order.status === 'PENDING_PAYMENT') &&
      order.amountPaid === 0 ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start text-danger"
          disabled={cancel.isPending}
          onClick={() => {
            if (window.confirm(t('cancelConfirm'))) cancel.mutate();
          }}
        >
          {t('cancel')}
        </Button>
      ) : null}
      {cancel.isError ? (
        <p role="alert" className="text-sm text-danger">
          {t('cancelFailed')}
        </p>
      ) : null}
    </article>
  );
}
