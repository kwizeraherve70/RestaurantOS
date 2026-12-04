'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { EmptyState } from '@/components/common/EmptyState';
import { PaymentReturnNotice } from '@/features/payments/PaymentReturnNotice';
import { Link } from '@/i18n/navigation';
import { api, queryKeys } from '@/lib/api-client';

import { GuestError } from './GuestError';
import { GuestOrderCard } from './GuestOrderCard';
import { useGuest } from './GuestSessionProvider';
import { GuestShell } from './GuestShell';

export function GuestOrders() {
  const t = useTranslations('customer.orders');
  const tCommon = useTranslations('common');
  const { qrToken } = useGuest();
  const returnedPayment = useSearchParams().get('payment');
  const orders = useQuery({
    queryKey: queryKeys.guestOrders,
    queryFn: api.orders.listMine,
    retry: false,
    // Safety net if the socket is down; events normally refresh this at once.
    refetchInterval: 60_000,
  });
  const list = [...(orders.data?.orders ?? [])].reverse();

  return (
    <GuestShell>
      <h1 className="mb-4 font-display text-2xl font-semibold">{t('title')}</h1>
      {returnedPayment ? (
        <PaymentReturnNotice key={returnedPayment} paymentId={returnedPayment} />
      ) : null}
      {orders.isPending ? (
        <p role="status" className="text-ink-muted">
          {tCommon('states.loading')}
        </p>
      ) : orders.error ? (
        <GuestError error={orders.error} onRetry={() => void orders.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title={t('empty')}>
          <Link href={`/t/${qrToken}`} className="text-brand underline underline-offset-4">
            {t('browseMenu')}
          </Link>
        </EmptyState>
      ) : (
        <ul aria-live="polite" className="flex flex-col gap-4">
          {list.map((order) => (
            <li key={order.id}>
              <GuestOrderCard order={order} />
            </li>
          ))}
        </ul>
      )}
    </GuestShell>
  );
}
