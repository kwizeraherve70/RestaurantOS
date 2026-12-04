'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { API_ERROR_CODES, REALTIME_EVENTS } from '@resto/shared';
import type { Order, OrderStatus } from '@resto/shared';

import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { Button } from '@/components/ui/Button';
import { api, ApiError, queryKeys } from '@/lib/api-client';
import { useNow } from '@/lib/useNow';

import { CancelOrderDialog } from './CancelOrderDialog';
import { groupKitchenOrders, KITCHEN_STATUSES } from './kitchen-columns';
import type { KitchenColumn } from './kitchen-columns';
import { OrderTicket } from './OrderTicket';

const COLUMNS: KitchenColumn[] = ['new', 'preparing', 'ready'];
const FRESH_MS = 10_000;

export interface KitchenBoardProps {
  onNewOrder: () => void;
}

/** Live order queue: New → Preparing → Ready, oldest first. */
export function KitchenBoard({ onNewOrder }: KitchenBoardProps) {
  const t = useTranslations('kitchen');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const now = useNow(15_000);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [rejecting, setRejecting] = useState<Order | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const orders = useQuery({
    queryKey: queryKeys.orders,
    queryFn: () => api.orders.list(KITCHEN_STATUSES),
    refetchInterval: 60_000,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.orders });

  useRealtimeEvent(REALTIME_EVENTS.orderCreated, (payload) => {
    refresh();
    const id = (payload as { id?: unknown; status?: unknown }).id;
    if (typeof id !== 'string' || (payload as { status?: unknown }).status !== 'PLACED') return;
    onNewOrder();
    setFresh((current) => new Set(current).add(id));
    setTimeout(() => {
      setFresh((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, FRESH_MS);
  });
  useRealtimeEvent(REALTIME_EVENTS.orderStatusChanged, refresh);

  const change = useMutation({
    mutationFn: ({
      order,
      status,
      reason,
    }: {
      order: Order;
      status: OrderStatus;
      reason?: string;
    }) => api.orders.changeStatus(order.id, { status, reason }),
    onSuccess: () => {
      setNotice(null);
      setRejecting(null);
    },
    onError: (error) => {
      setNotice(
        error instanceof ApiError && error.code === API_ERROR_CODES.conflict
          ? t('changedMeanwhile')
          : tCommon('errors.generic'),
      );
    },
    onSettled: refresh,
  });

  const columns = groupKitchenOrders(orders.data?.orders ?? []);

  if (orders.isPending) {
    return (
      <p role="status" className="text-xl">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (orders.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-xl">{tCommon('errors.generic')}</p>
        <Button onClick={() => void orders.refetch()}>{tCommon('actions.retry')}</Button>
      </div>
    );
  }

  return (
    <>
      {notice ? (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-danger bg-surface-raised px-4 py-3 text-lg text-danger"
        >
          {notice}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-3">
        {COLUMNS.map((column) => (
          <section
            key={column}
            aria-labelledby={`column-${column}`}
            className="flex flex-col gap-3"
          >
            <h2 id={`column-${column}`} className="flex items-center gap-2 text-2xl font-semibold">
              {t(`columns.${column}`)}
              <span className="rounded-full bg-surface-raised px-2.5 text-lg text-ink tabular-nums">
                {columns[column].length}
              </span>
            </h2>
            {columns[column].length === 0 ? (
              <p className="rounded-2xl border border-dashed border-ink-muted px-4 py-8 text-center text-lg opacity-80">
                {t(`empty.${column}`)}
              </p>
            ) : (
              columns[column].map((order) => (
                <OrderTicket
                  key={order.id}
                  order={order}
                  now={now}
                  fresh={fresh.has(order.id)}
                  busy={change.isPending && change.variables.order.id === order.id}
                  onAdvance={(status) => change.mutate({ order, status })}
                  onReject={() => setRejecting(order)}
                />
              ))
            )}
          </section>
        ))}
      </div>
      <CancelOrderDialog
        key={rejecting?.id ?? 'none'}
        orderNumber={rejecting?.number ?? null}
        pending={change.isPending}
        onClose={() => setRejecting(null)}
        onConfirm={(reason) => {
          if (rejecting) change.mutate({ order: rejecting, status: 'CANCELLED', reason });
        }}
      />
    </>
  );
}
