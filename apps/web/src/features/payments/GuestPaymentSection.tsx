'use client';

import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';

import { API_ERROR_CODES, orderBalance } from '@resto/shared';
import type { Order } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { useGuest } from '@/features/guest/GuestSessionProvider';
import { useRestaurant } from '@/features/guest/useRestaurant';
import { api, ApiError } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';

type PayErrorKey = 'unavailable' | 'paid' | 'generic';

function errorKey(error: unknown): PayErrorKey {
  if (!(error instanceof ApiError)) return 'generic';
  if (error.code === API_ERROR_CODES.paymentUnavailable) return 'unavailable';
  if (error.code === API_ERROR_CODES.nothingToPay) return 'paid';
  return 'generic';
}

/** What the guest has paid on an order, and — with online payments on — a button to pay the rest. */
export function GuestPaymentSection({ order }: { order: Order }) {
  const t = useTranslations('customer.payment');
  const locale = useLocale();
  const { qrToken } = useGuest();
  const restaurant = useRestaurant();
  const due = orderBalance(order);
  const online = restaurant.data?.onlinePayments ?? false;

  const pay = useMutation({
    mutationFn: () =>
      api.payments.startCheckout({
        orderId: order.id,
        returnPath: `/${locale}/t/${qrToken}/orders`,
      }),
    // Leave the page for the gateway's hosted checkout; it sends the guest back here.
    onSuccess: ({ checkoutUrl }) => window.location.assign(checkoutUrl),
  });

  if (order.status === 'CANCELLED') return null;
  if (due === 0) {
    return <p className="text-sm font-semibold text-status-ready">{t('paid')}</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      {order.amountPaid > 0 ? (
        <p className="text-sm tabular-nums">
          {t('paidPartly', {
            paid: formatMoney(order.amountPaid, order.currency, locale),
            due: formatMoney(due, order.currency, locale),
          })}
        </p>
      ) : null}
      {order.status === 'PENDING_PAYMENT' ? (
        <p className="text-sm font-medium">{t('awaitingPayment')}</p>
      ) : null}
      {online ? (
        <>
          <Button
            size="lg"
            variant={order.status === 'PENDING_PAYMENT' ? 'primary' : 'secondary'}
            disabled={pay.isPending || pay.isSuccess}
            onClick={() => pay.mutate()}
          >
            {pay.isPending || pay.isSuccess
              ? t('redirecting')
              : t('payOnline', { amount: formatMoney(due, order.currency, locale) })}
          </Button>
          <p className="text-xs text-ink-muted">{t('secureNote')}</p>
        </>
      ) : null}
      {order.status === 'PENDING_PAYMENT' ? (
        <p className="text-sm text-ink-muted">{t('orPayWaiter')}</p>
      ) : null}
      {pay.isError ? (
        <p role="alert" className="text-sm text-danger">
          {t(`errors.${errorKey(pay.error)}`)}
        </p>
      ) : null}
    </div>
  );
}
