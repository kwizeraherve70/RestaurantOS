'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { ORDER_STATUSES, REALTIME_EVENTS } from '@resto/shared';
import type { Locale, OrderStatus } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { OrderStatusBadge } from '@/components/common/OrderStatusBadge';
import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useRestaurant } from '@/features/guest/useRestaurant';
import { api, queryKeys } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';

import { OrderDetailDialog } from './OrderDetailDialog';

const PERIOD_DAYS = { day: 1, week: 7, month: 30, all: null } as const;
type Period = keyof typeof PERIOD_DAYS;

const since = (period: Period) => {
  const days = PERIOD_DAYS[period];
  return days === null ? undefined : new Date(Date.now() - days * 86_400_000).toISOString();
};

/** Every order, newest first, with filters and a detail view. */
export function AdminOrders() {
  const t = useTranslations('admin.orders');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const restaurant = useRestaurant();
  const timeZone = restaurant.data?.timezone ?? 'UTC';

  const [period, setPeriod] = useState<Period>('day');
  // Fixed when the period is picked, so the query key stays stable between renders.
  const [from, setFrom] = useState(() => since('day'));
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [tableId, setTableId] = useState('');
  const [number, setNumber] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const tables = useQuery({ queryKey: queryKeys.tables, queryFn: api.tables.list });
  // A number search looks across all time and ignores the other filters.
  const parsedNumber = /^\d+$/.test(number.trim()) ? Number(number.trim()) : undefined;
  const filters = parsedNumber
    ? { number: parsedNumber }
    : { from, status: status || undefined, tableId: tableId || undefined };
  const history = useInfiniteQuery({
    queryKey: queryKeys.orderHistoryPage(filters),
    queryFn: ({ pageParam }) => api.orders.history({ ...filters, before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['orders'] });
  useRealtimeEvent(REALTIME_EVENTS.orderCreated, refresh);
  useRealtimeEvent(REALTIME_EVENTS.orderStatusChanged, refresh);
  useRealtimeEvent(REALTIME_EVENTS.paymentUpdated, () => {
    refresh();
    void queryClient.invalidateQueries({ queryKey: queryKeys.payments });
  });

  const orders = history.data?.pages.flatMap((page) => page.orders) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label={t('number')}
          inputMode="numeric"
          placeholder={t('numberPlaceholder')}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
        <Select
          label={t('period')}
          value={period}
          disabled={parsedNumber !== undefined}
          onChange={(event) => {
            const next = event.target.value as Period;
            setPeriod(next);
            setFrom(since(next));
          }}
        >
          {(Object.keys(PERIOD_DAYS) as Period[]).map((value) => (
            <option key={value} value={value}>
              {t(`periods.${value}`)}
            </option>
          ))}
        </Select>
        <Select
          label={t('status')}
          value={status}
          disabled={parsedNumber !== undefined}
          onChange={(event) => setStatus(event.target.value as OrderStatus | '')}
        >
          <option value="">{t('all')}</option>
          {ORDER_STATUSES.map((value) => (
            <option key={value} value={value}>
              {tCommon(`orderStatus.${value}`)}
            </option>
          ))}
        </Select>
        <Select
          label={t('table')}
          value={tableId}
          disabled={parsedNumber !== undefined}
          onChange={(event) => setTableId(event.target.value)}
        >
          <option value="">{t('all')}</option>
          {(tables.data?.tables ?? []).map((table) => (
            <option key={table.id} value={table.id}>
              {table.label}
            </option>
          ))}
        </Select>
      </div>

      {history.isPending ? (
        <p role="status" className="text-ink-muted">
          {tCommon('states.loading')}
        </p>
      ) : history.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>{tCommon('errors.generic')}</p>
          <Button variant="secondary" onClick={() => void history.refetch()}>
            {tCommon('actions.retry')}
          </Button>
        </div>
      ) : orders.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-2xl border border-line bg-surface-raised">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('orderColumn')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('time')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('table')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('status')}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {t('total')}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {t('paid')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    <span className="sr-only">{t('actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((order) => (
                  <tr key={order.id}>
                    <th scope="row" className="px-4 py-2 font-semibold tabular-nums">
                      #{order.number}
                      <span className="block text-xs font-normal text-ink-muted">
                        {t('itemCount', {
                          count: order.items.reduce((sum, item) => sum + item.quantity, 0),
                        })}
                      </span>
                    </th>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {formatDateTime(new Date(order.createdAt), locale, timeZone)}
                    </td>
                    <td className="px-4 py-2">{order.table.label}</td>
                    <td className="px-4 py-2">
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatMoney(order.total, order.currency, locale)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">
                      {order.status === 'CANCELLED' && order.amountPaid === 0
                        ? '—'
                        : formatMoney(order.amountPaid, order.currency, locale)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('viewOrder', { number: order.number })}
                        onClick={() => setOpenId(order.id)}
                      >
                        {t('view')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {history.hasNextPage ? (
            <Button
              variant="secondary"
              className="self-center"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              {history.isFetchingNextPage ? tCommon('states.loading') : t('loadMore')}
            </Button>
          ) : null}
        </>
      )}

      <OrderDetailDialog orderId={openId} timeZone={timeZone} onClose={() => setOpenId(null)} />
    </div>
  );
}
