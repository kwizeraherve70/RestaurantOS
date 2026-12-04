import { useQueryClient } from '@tanstack/react-query';

import { REALTIME_EVENTS } from '@resto/shared';

import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { queryKeys } from '@/lib/api-client';

/** Keeps the guest's menu, orders and requests fresh from socket events. */
export function useGuestRealtime(): void {
  const queryClient = useQueryClient();
  const refresh = (queryKey: readonly string[]) => () =>
    void queryClient.invalidateQueries({ queryKey });

  useRealtimeEvent(REALTIME_EVENTS.menuAvailabilityChanged, refresh(queryKeys.menu));
  useRealtimeEvent(REALTIME_EVENTS.orderCreated, refresh(queryKeys.guestOrders));
  useRealtimeEvent(REALTIME_EVENTS.orderStatusChanged, refresh(queryKeys.guestOrders));
  useRealtimeEvent(REALTIME_EVENTS.paymentUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.guestOrders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.payments });
  });
  useRealtimeEvent(REALTIME_EVENTS.assistanceRequested, refresh(queryKeys.guestRequests));
  useRealtimeEvent(REALTIME_EVENTS.assistanceAcknowledged, refresh(queryKeys.guestRequests));
  useRealtimeEvent(REALTIME_EVENTS.assistanceResolved, refresh(queryKeys.guestRequests));
}
