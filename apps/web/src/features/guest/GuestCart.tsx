'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { API_ERROR_CODES, calculateOrderTotals, MAX_LINE_QUANTITY } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { indexMenu, resolveCart } from '@/features/cart/resolve-cart';
import { Link, useRouter } from '@/i18n/navigation';
import { api, ApiError, queryKeys } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

import { GuestError } from './GuestError';
import { useCart, useGuest } from './GuestSessionProvider';
import { GuestShell } from './GuestShell';
import { QuantityStepper } from './QuantityStepper';
import { useRestaurant } from './useRestaurant';

export function GuestCart() {
  const t = useTranslations('customer.cart');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { qrToken } = useGuest();
  const { cart, lines } = useCart();
  const restaurant = useRestaurant();
  const menu = useQuery({ queryKey: queryKeys.menu, queryFn: api.menu.get });
  const [notes, setNotes] = useState('');

  const index = useMemo(() => (menu.data ? indexMenu(menu.data) : null), [menu.data]);
  const resolved = index ? resolveCart(lines, index) : [];
  const currency = menu.data?.currency ?? restaurant.data?.currency ?? 'RWF';
  const totals = restaurant.data
    ? calculateOrderTotals(
        resolved.map((line) => line.lineTotal),
        restaurant.data.pricing,
      )
    : null;
  const blocked = resolved.some((line) => line.problem !== null);

  const place = useMutation({
    mutationFn: () =>
      api.orders.place({
        items: lines.map(({ menuItemId, quantity, modifierIds, notes: lineNotes }) => ({
          menuItemId,
          quantity,
          modifierIds,
          notes: lineNotes,
        })),
        notes: notes.trim() || undefined,
        clientRequestId: cart.beginCheckout(),
      }),
    onSuccess: () => {
      cart.clear();
      void queryClient.invalidateQueries({ queryKey: queryKeys.guestOrders });
      router.push(`/t/${qrToken}/orders`);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === API_ERROR_CODES.itemUnavailable) {
        // Something sold out meanwhile: refresh the menu so the line is flagged. The failed
        // attempt created nothing, so the next one may use a new idempotency key.
        void queryClient.invalidateQueries({ queryKey: queryKeys.menu });
      }
    },
  });

  const unavailableError =
    place.error instanceof ApiError && place.error.code === API_ERROR_CODES.itemUnavailable;

  if (lines.length === 0) {
    return (
      <GuestShell>
        <h1 className="mb-4 font-display text-2xl font-semibold">{t('title')}</h1>
        <EmptyState title={t('empty')}>
          <Link href={`/t/${qrToken}`} className="text-brand underline underline-offset-4">
            {t('browseMenu')}
          </Link>
        </EmptyState>
      </GuestShell>
    );
  }

  return (
    <GuestShell>
      <h1 className="mb-4 font-display text-2xl font-semibold">{t('title')}</h1>
      {menu.isPending ? (
        <p role="status" className="text-ink-muted">
          {tCommon('states.loading')}
        </p>
      ) : menu.error ? (
        <GuestError error={menu.error} onRetry={() => void menu.refetch()} />
      ) : (
        <div className="flex flex-col gap-5">
          <ul className="flex flex-col gap-3">
            {resolved.map(({ line, item, modifiers, lineTotal, problem }) => (
              <li
                key={line.key}
                className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-raised p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {item ? localize(item.name, locale) : t('removedItem')}
                    </p>
                    {modifiers.length > 0 ? (
                      <p className="text-sm text-ink-muted">
                        {modifiers.map((entry) => localize(entry.modifier.name, locale)).join(', ')}
                      </p>
                    ) : null}
                    {line.notes ? <p className="text-sm text-ink-muted">“{line.notes}”</p> : null}
                  </div>
                  <p className="font-semibold tabular-nums">
                    {formatMoney(lineTotal, currency, locale)}
                  </p>
                </div>
                {problem ? (
                  <p role="alert" className="text-sm font-medium text-danger">
                    {t(`problems.${problem}`)}
                  </p>
                ) : null}
                <div className="flex items-center justify-between">
                  <QuantityStepper
                    value={line.quantity}
                    min={1}
                    max={MAX_LINE_QUANTITY}
                    onChange={(quantity) => cart.setQuantity(line.key, quantity)}
                  />
                  <Button variant="ghost" size="sm" onClick={() => cart.remove(line.key)}>
                    {t('remove')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>

          <Textarea
            label={t('orderNotes')}
            placeholder={t('orderNotesPlaceholder')}
            maxLength={500}
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />

          {totals ? (
            <dl className="flex flex-col gap-1 rounded-2xl border border-line bg-surface-raised p-4 tabular-nums">
              <div className="flex justify-between">
                <dt>{t('subtotal')}</dt>
                <dd>{formatMoney(totals.subtotal, currency, locale)}</dd>
              </div>
              {totals.serviceChargeAmount > 0 ? (
                <div className="flex justify-between text-ink-muted">
                  <dt>{t('serviceCharge')}</dt>
                  <dd>{formatMoney(totals.serviceChargeAmount, currency, locale)}</dd>
                </div>
              ) : null}
              {totals.taxAmount > 0 ? (
                <div className="flex justify-between text-ink-muted">
                  <dt>{restaurant.data?.pricing.pricesIncludeTax ? t('taxIncluded') : t('tax')}</dt>
                  <dd>{formatMoney(totals.taxAmount, currency, locale)}</dd>
                </div>
              ) : null}
              <div className="mt-1 flex justify-between border-t border-line pt-2 text-lg font-semibold">
                <dt>{t('total')}</dt>
                <dd>{formatMoney(totals.total, currency, locale)}</dd>
              </div>
            </dl>
          ) : null}

          <p className="text-sm text-ink-muted">
            {restaurant.data?.paymentMode === 'PAY_FIRST' ? t('payFirst') : t('payAtTable')}
          </p>

          {place.error ? (
            unavailableError ? (
              <p
                role="alert"
                className="rounded-lg border border-danger px-3 py-2 text-sm text-danger"
              >
                {t('unavailableError')}
              </p>
            ) : (
              <GuestError error={place.error} onRetry={() => place.mutate()} />
            )
          ) : null}

          <Button
            size="xl"
            onClick={() => place.mutate()}
            disabled={blocked || place.isPending || !totals}
          >
            {place.isPending ? t('placing') : t('placeOrder')}
          </Button>
        </div>
      )}
    </GuestShell>
  );
}
