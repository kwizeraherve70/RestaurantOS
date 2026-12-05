'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { FINAL_ORDER_STATUSES } from '@resto/shared';
import type { Locale, Order } from '@resto/shared';

import { OrderStatusBadge } from '@/components/common/OrderStatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { CancelOrderDialog } from '@/features/kitchen/CancelOrderDialog';
import { api, queryKeys } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

const TIMELINE = [
  'createdAt',
  'placedAt',
  'acceptedAt',
  'preparingAt',
  'readyAt',
  'servedAt',
  'completedAt',
  'cancelledAt',
] as const;

export interface OrderDetailDialogProps {
  orderId: string | null;
  timeZone: string;
  onClose: () => void;
}

/** One order: lines, totals, what happened when, payments, and cancelling it. */
export function OrderDetailDialog({ orderId, timeZone, onClose }: OrderDetailDialogProps) {
  const t = useTranslations('admin.orders');
  const tPayments = useTranslations('admin.payments');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [cancelling, setCancelling] = useState(false);

  const order = useQuery({
    queryKey: queryKeys.order(orderId ?? ''),
    queryFn: () => api.orders.get(orderId ?? ''),
    enabled: orderId !== null,
  });
  const payments = useQuery({
    queryKey: queryKeys.orderPayments(orderId ?? ''),
    queryFn: () => api.payments.forOrder(orderId ?? ''),
    enabled: orderId !== null,
  });
  const cancel = useMutation({
    mutationFn: (reason: string) =>
      api.orders.changeStatus(orderId ?? '', { status: 'CANCELLED', reason }),
    onSuccess: () => setCancelling(false),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });

  const data: Order | undefined = order.data;
  const money = (amount: number) => formatMoney(amount, data?.currency ?? 'RWF', locale);
  const time = (iso: string) => formatDateTime(new Date(iso), locale, timeZone);
  const final = data ? (FINAL_ORDER_STATUSES as readonly string[]).includes(data.status) : true;

  return (
    <Dialog
      open={orderId !== null}
      onClose={onClose}
      title={data ? t('detailTitle', { number: data.number }) : t('detailLoading')}
      closeLabel={tCommon('actions.close')}
    >
      {order.isPending ? (
        <p role="status" className="text-ink-muted">
          {tCommon('states.loading')}
        </p>
      ) : !data ? (
        <p role="alert">{tCommon('errors.generic')}</p>
      ) : (
        <div className="flex flex-col gap-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={data.status} />
            <span>{t('tableLabel', { label: data.table.label })}</span>
            {data.source === 'AI' ? <Badge>{t('viaAssistant')}</Badge> : null}
          </div>

          <section aria-labelledby="order-lines" className="flex flex-col gap-2">
            <h3 id="order-lines" className="font-semibold">
              {t('items')}
            </h3>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {data.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className={item.status === 'CANCELLED' ? 'line-through' : undefined}>
                      <span className="tabular-nums">{item.quantity}×</span>{' '}
                      {localize(item.name, locale)}
                    </p>
                    {item.modifiers.length > 0 ? (
                      <p className="text-ink-muted">
                        {item.modifiers.map((m) => localize(m.name, locale)).join(' · ')}
                      </p>
                    ) : null}
                    {item.notes ? <p className="text-ink-muted">“{item.notes}”</p> : null}
                  </div>
                  <span className="shrink-0 tabular-nums">{money(item.lineTotal)}</span>
                </li>
              ))}
            </ul>
            {data.notes ? (
              <p>
                <span className="text-ink-muted">{t('orderNote')}</span> {data.notes}
              </p>
            ) : null}
          </section>

          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
            <dt className="text-ink-muted">{t('subtotal')}</dt>
            <dd className="text-right">{money(data.subtotal)}</dd>
            {data.serviceChargeAmount > 0 ? (
              <>
                <dt className="text-ink-muted">{t('serviceCharge')}</dt>
                <dd className="text-right">{money(data.serviceChargeAmount)}</dd>
              </>
            ) : null}
            {data.taxAmount > 0 ? (
              <>
                <dt className="text-ink-muted">{t('tax')}</dt>
                <dd className="text-right">{money(data.taxAmount)}</dd>
              </>
            ) : null}
            <dt className="font-semibold">{t('total')}</dt>
            <dd className="text-right font-semibold">{money(data.total)}</dd>
            <dt className="text-ink-muted">{t('paid')}</dt>
            <dd className="text-right">{money(data.amountPaid)}</dd>
          </dl>

          <section aria-labelledby="order-timeline" className="flex flex-col gap-2">
            <h3 id="order-timeline" className="font-semibold">
              {t('timeline')}
            </h3>
            <ol className="flex flex-col gap-1">
              {TIMELINE.filter((field) => data[field]).map((field) => (
                <li key={field} className="flex justify-between gap-3">
                  <span>{t(`events.${field}`)}</span>
                  <span className="text-ink-muted tabular-nums">{time(data[field] ?? '')}</span>
                </li>
              ))}
            </ol>
            {data.cancelReason ? (
              <p>
                <span className="text-ink-muted">{t('cancelReason')}</span> {data.cancelReason}
              </p>
            ) : null}
          </section>

          <section aria-labelledby="order-payments" className="flex flex-col gap-2">
            <h3 id="order-payments" className="font-semibold">
              {t('payments')}
            </h3>
            {payments.isPending ? (
              <p className="text-ink-muted">{tCommon('states.loading')}</p>
            ) : (payments.data?.payments ?? []).length === 0 ? (
              <p className="text-ink-muted">{t('noPayments')}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {payments.data?.payments.map((payment) => (
                  <li key={payment.id} className="flex flex-wrap justify-between gap-x-3">
                    <span>
                      {tPayments(`methods.${payment.method}`)} ·{' '}
                      {tPayments(`statuses.${payment.status}`)}
                    </span>
                    <span className="tabular-nums">
                      {money(payment.amount)}{' '}
                      <span className="text-ink-muted">{time(payment.createdAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {cancel.error ? (
            <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-danger">
              {errorMessage(cancel.error)}
            </p>
          ) : null}
          {final ? null : (
            <div className="flex flex-col items-end gap-2">
              {data.amountPaid > 0 ? <p className="text-ink-muted">{t('cancelPaidHint')}</p> : null}
              <Button
                variant="secondary"
                className="text-danger"
                onClick={() => setCancelling(true)}
              >
                {t('cancelOrder')}
              </Button>
            </div>
          )}
        </div>
      )}
      <CancelOrderDialog
        key={cancelling ? 'open' : 'closed'}
        orderNumber={cancelling && data ? data.number : null}
        onClose={() => setCancelling(false)}
        onConfirm={(reason) => cancel.mutate(reason)}
        pending={cancel.isPending}
        messages="admin.orders.cancel"
      />
    </Dialog>
  );
}
