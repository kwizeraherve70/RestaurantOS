'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { MenuItem } from '@resto/shared';

import { Dialog } from '@/components/ui/Dialog';
import type { MenuIndex } from '@/features/cart/resolve-cart';
import { localize } from '@/lib/localize';

import { ItemForm } from './ItemForm';

export interface ItemSheetProps {
  item: MenuItem | null;
  index: MenuIndex;
  currency: string;
  onClose: () => void;
}

export function ItemSheet({ item, index, currency, onClose }: ItemSheetProps) {
  const tCommon = useTranslations('common');
  const locale = useLocale();
  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      title={item ? localize(item.name, locale) : ''}
      closeLabel={tCommon('actions.close')}
      variant="sheet"
    >
      {/* Keyed so each opened item starts with a fresh selection. */}
      {item ? (
        <ItemForm key={item.id} item={item} index={index} currency={currency} onDone={onClose} />
      ) : null}
    </Dialog>
  );
}
