'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import { Button } from '@/components/ui/Button';
import { useGuest } from '@/features/guest/GuestSessionProvider';
import { useRouter } from '@/i18n/navigation';
import { api, queryKeys } from '@/lib/api-client';
import { cn } from '@/lib/cn';

/** How long to keep asking while the gateway confirms: 24 × 5 s = 2 minutes. */
const POLL_MS = 5000;
const MAX_POLLS = 24;

/** Shown after the gateway sends the guest back (`?payment=<id>`), until dismissed. */
export function PaymentReturnNotice({ paymentId }: { paymentId: string }) {
  const t = useTranslations('customer.payment');
  const { qrToken } = useGuest();
  const router = useRouter();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: queryKeys.guestPayment(paymentId),
    queryFn: () => api.payments.guestStatus(paymentId),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.status === 'PENDING' && query.state.dataUpdateCount < MAX_POLLS
        ? POLL_MS
        : false,
  });

  const outcome = status.data?.status;
  useEffect(() => {
    if (outcome && outcome !== 'PENDING') {
      void queryClient.invalidateQueries({ queryKey: queryKeys.guestOrders });
    }
  }, [outcome, queryClient]);

  if (status.isPending) return null;
  const key = status.error ? 'unknown' : (outcome ?? 'unknown');
  const good = key === 'SUCCEEDED';
  const bad = key === 'FAILED' || key === 'CANCELLED' || key === 'unknown';

  return (
    <div
      role="status"
      className={cn(
        'mb-4 flex items-start justify-between gap-3 rounded-2xl border p-4',
        good && 'border-status-ready',
        bad && 'border-danger',
        !good && !bad && 'border-line',
      )}
    >
      <p className={cn('font-medium', good && 'text-status-ready', bad && 'text-danger')}>
        {t(`return.${key}`)}
      </p>
      <Button variant="ghost" size="sm" onClick={() => router.replace(`/t/${qrToken}/orders`)}>
        {t('dismiss')}
      </Button>
    </div>
  );
}
