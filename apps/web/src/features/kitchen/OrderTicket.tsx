'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Order, OrderStatus } from '@resto/shared';

import { OrderStatusBadge } from '@/components/common/OrderStatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { minutesSince } from '@/lib/format';
import { localize } from '@/lib/localize';

import { LATE_AFTER_MINUTES, NEXT_KITCHEN_STATUS } from './kitchen-columns';

export interface OrderTicketProps {
  order: Order;
  now: number;
  fresh: boolean;
  busy: boolean;
  onAdvance: (status: OrderStatus) => void;
  onReject: () => void;
}

export function OrderTicket({ order, now, fresh, busy, onAdvance, onReject }: OrderTicketProps) {
  const t = useTranslations('kitchen.ticket');
  const locale = useLocale();
  const minutes = minutesSince(order.placedAt ?? order.createdAt, now);
  const late = order.status !== 'READY' && minutes >= LATE_AFTER_MINUTES;
  const next = NEXT_KITCHEN_STATUS[order.status];

  return (
    <article
      aria-label={t('label', { number: order.number, table: order.table.label })}
      className={cn(
        'flex flex-col gap-3 rounded-2xl border-2 bg-surface-raised p-4 text-ink',
        late ? 'border-danger' : 'border-line',
        fresh && 'animate-pulse border-status-new',
      )}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[32px] leading-none font-bold tabular-nums">#{order.number}</p>
          <p className="mt-1 text-xl font-semibold">{t('table', { label: order.table.label })}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <OrderStatusBadge status={order.status} className="text-sm" />
          <span
            className={cn(
              'text-lg tabular-nums',
              late ? 'font-bold text-danger' : 'text-ink-muted',
            )}
          >
            {t('minutes', { minutes })}
          </span>
          {late ? <Badge tone="danger">{t('late')}</Badge> : null}
        </div>
      </header>

      <ul className="flex flex-col gap-2 border-t border-line pt-3">
        {order.items.map((item) => (
          <li key={item.id} className="text-xl leading-snug">
            <span className="font-bold tabular-nums">{item.quantity} ×</span>{' '}
            {localize(item.name, locale)}
            {item.modifiers.length > 0 ? (
              <span className="block pl-8 text-lg text-ink-muted">
                {item.modifiers.map((modifier) => localize(modifier.name, locale)).join(' · ')}
              </span>
            ) : null}
            {item.notes ? (
              <span className="block pl-8 text-lg font-semibold text-status-preparing">
                ⚠ {item.notes}
              </span>
            ) : null}
            {item.prepStation ? (
              <span className="block pl-8 text-sm text-ink-muted uppercase">
                {item.prepStation}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {order.notes ? (
        <p className="rounded-lg border border-status-preparing px-3 py-2 text-lg">
          <span className="font-semibold">{t('orderNotes')}: </span>
          {order.notes}
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap gap-2">
        {next ? (
          <Button
            size="xl"
            className="min-h-14 flex-1"
            disabled={busy}
            onClick={() => onAdvance(next)}
          >
            {t(`actions.${next}`)}
          </Button>
        ) : (
          <p className="text-lg text-ink-muted">{t('waitingForWaiter')}</p>
        )}
        {order.status === 'PLACED' || order.status === 'ACCEPTED' ? (
          <Button
            size="xl"
            variant="secondary"
            className="min-h-14"
            disabled={busy}
            onClick={onReject}
          >
            {t('reject')}
          </Button>
        ) : null}
      </div>
    </article>
  );
}
