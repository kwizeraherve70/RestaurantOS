'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { MenuItem } from '@resto/shared';

import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';
import { formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

export interface MenuItemCardProps {
  item: MenuItem;
  currency: string;
  onOpen: () => void;
}

export function MenuItemCard({ item, currency, onOpen }: MenuItemCardProps) {
  const t = useTranslations('customer.item');
  const locale = useLocale();
  const name = localize(item.name, locale);
  const description = item.description ? localize(item.description, locale) : null;

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!item.available}
      className={cn(
        'flex w-full items-stretch gap-3 rounded-2xl border border-line bg-surface-raised p-3 text-left',
        'focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none',
        item.available ? 'hover:border-ink-muted' : 'cursor-not-allowed opacity-70',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-base font-semibold">{name}</span>
        {description ? (
          <span className="line-clamp-2 text-sm text-ink-muted">{description}</span>
        ) : null}
        <span className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <span className="font-semibold tabular-nums">
            {formatMoney(item.price, currency, locale)}
          </span>
          {item.available ? null : <Badge tone="danger">{t('soldOut')}</Badge>}
          {item.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </span>
      </div>
      {item.imageUrl ? (
        // Menu photos come from arbitrary restaurant URLs, so next/image remote config can't list them.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.imageUrl}
          alt=""
          loading="lazy"
          className="size-24 shrink-0 rounded-xl object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-24 shrink-0 items-center justify-center rounded-xl bg-surface font-display text-3xl text-ink-muted"
        >
          {name.charAt(0)}
        </span>
      )}
    </button>
  );
}
