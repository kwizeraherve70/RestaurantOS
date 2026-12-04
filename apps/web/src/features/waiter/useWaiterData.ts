import { useQuery, useQueryClient } from '@tanstack/react-query';

import { REALTIME_EVENTS } from '@resto/shared';

import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { api, queryKeys } from '@/lib/api-client';

/** Tables, unfinished orders and open requests, kept fresh by socket events. */
export function useWaiterData() {
  const queryClient = useQueryClient();
  const tables = useQuery({
    queryKey: queryKeys.tables,
    queryFn: api.tables.list,
    refetchInterval: 60_000,
  });
  const orders = useQuery({
    queryKey: queryKeys.orders,
    queryFn: () => api.orders.list(),
    refetchInterval: 60_000,
  });
  const requests = useQuery({
    queryKey: queryKeys.requests,
    queryFn: api.service.list,
    refetchInterval: 60_000,
  });

  const refresh =
    (...keys: (readonly string[])[]) =>
    () => {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
    };
  const orderChanged = refresh(queryKeys.orders, queryKeys.tables);
  const requestChanged = refresh(queryKeys.requests);
  useRealtimeEvent(REALTIME_EVENTS.orderCreated, orderChanged);
  useRealtimeEvent(REALTIME_EVENTS.orderStatusChanged, orderChanged);
  useRealtimeEvent(REALTIME_EVENTS.paymentUpdated, refresh(queryKeys.orders, queryKeys.payments));
  useRealtimeEvent(REALTIME_EVENTS.assistanceRequested, requestChanged);
  useRealtimeEvent(REALTIME_EVENTS.assistanceAcknowledged, requestChanged);
  useRealtimeEvent(REALTIME_EVENTS.assistanceResolved, requestChanged);

  return { tables, orders, requests };
}
