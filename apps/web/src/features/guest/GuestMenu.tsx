'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import type { MenuItem } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { indexMenu, resolveCart } from '@/features/cart/resolve-cart';
import { Link } from '@/i18n/navigation';
import { api, queryKeys } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

import { GuestError } from './GuestError';
import { useCart, useGuest } from './GuestSessionProvider';
import { GuestShell } from './GuestShell';
import { ItemSheet } from './ItemSheet';
import { MenuItemCard } from './MenuItemCard';

export function GuestMenu() {
  const t = useTranslations('customer');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const { qrToken } = useGuest();
  const { lines } = useCart();
  const menu = useQuery({ queryKey: queryKeys.menu, queryFn: api.menu.get });
  const [openItem, setOpenItem] = useState<MenuItem | null>(null);

  const index = useMemo(() => (menu.data ? indexMenu(menu.data) : null), [menu.data]);
  const categories = (menu.data?.categories ?? []).filter((category) => category.items.length > 0);
  const currency = menu.data?.currency ?? 'RWF';
  const resolved = index ? resolveCart(lines, index) : [];
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = resolved.reduce((sum, line) => sum + line.lineTotal, 0);

  const cartBar =
    count > 0 ? (
      <Link
        href={`/t/${qrToken}/cart`}
        className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-brand px-4 text-brand-contrast hover:bg-brand-strong focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <span className="font-semibold">{t('cart.viewCart', { count })}</span>
        <span className="tabular-nums">{formatMoney(subtotal, currency, locale)}</span>
      </Link>
    ) : null;

  return (
    <GuestShell bottomBar={cartBar}>
      <h1 className="sr-only">{t('menu.title')}</h1>
      {menu.isPending ? (
        <p role="status" className="text-ink-muted">
          {tCommon('states.loading')}
        </p>
      ) : menu.error ? (
        <GuestError error={menu.error} onRetry={() => void menu.refetch()} />
      ) : categories.length === 0 ? (
        <EmptyState title={t('menu.empty')} />
      ) : (
        <>
          <nav
            aria-label={t('menu.categories')}
            className="sticky top-0 z-10 -mx-4 mb-4 overflow-x-auto border-b border-line bg-surface/95 px-4 py-2 backdrop-blur"
          >
            <ul className="flex gap-2">
              {categories.map((category) => (
                <li key={category.id} className="shrink-0">
                  <a
                    href={`#category-${category.id}`}
                    className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface-raised px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
                  >
                    {localize(category.name, locale)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex flex-col gap-8">
            {categories.map((category) => (
              <section
                key={category.id}
                id={`category-${category.id}`}
                aria-labelledby={`category-${category.id}-title`}
                className="scroll-mt-20"
              >
                <h2
                  id={`category-${category.id}-title`}
                  className="mb-3 font-display text-xl font-semibold"
                >
                  {localize(category.name, locale)}
                </h2>
                <ul className="flex flex-col gap-3">
                  {category.items.map((item) => (
                    <li key={item.id}>
                      <MenuItemCard
                        item={item}
                        currency={currency}
                        onOpen={() => setOpenItem(item)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
      {index ? (
        <ItemSheet
          item={openItem}
          index={index}
          currency={currency}
          onClose={() => setOpenItem(null)}
        />
      ) : null}
    </GuestShell>
  );
}
