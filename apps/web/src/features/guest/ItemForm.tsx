'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { MAX_LINE_QUANTITY } from '@resto/shared';
import type { MenuItem } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import type { MenuIndex } from '@/features/cart/resolve-cart';
import { selectionProblem } from '@/features/cart/resolve-cart';
import { formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

import { useCart } from './GuestSessionProvider';
import { ModifierPicker } from './ModifierPicker';
import { QuantityStepper } from './QuantityStepper';

export interface ItemFormProps {
  item: MenuItem;
  index: MenuIndex;
  currency: string;
  onDone: () => void;
}

export function ItemForm({ item, index, currency, onDone }: ItemFormProps) {
  const t = useTranslations('customer.item');
  const locale = useLocale();
  const { cart } = useCart();
  const [selected, setSelected] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const groups = item.modifierGroupIds.flatMap((id) => {
    const group = index.groups.get(id);
    return group ? [group] : [];
  });
  const unitPrice =
    item.price +
    selected.reduce((sum, id) => sum + (index.modifiers.get(id)?.modifier.priceDelta ?? 0), 0);
  const problem = selectionProblem(item, selected, index);

  function add() {
    setSubmitted(true);
    if (problem || !item.available) return;
    cart.add({
      menuItemId: item.id,
      quantity,
      modifierIds: selected,
      notes: notes.trim() || undefined,
    });
    onDone();
  }

  const description = item.description ? localize(item.description, locale) : null;

  return (
    <div className="flex flex-col gap-5">
      {description ? <p className="text-ink-muted">{description}</p> : null}
      {item.allergens.length > 0 ? (
        <p className="text-sm">
          <span className="font-medium">{t('allergens')}: </span>
          {item.allergens.join(', ')}
        </p>
      ) : null}
      {groups.map((group) => (
        <ModifierPicker
          key={group.id}
          group={group}
          currency={currency}
          selected={selected}
          onChange={setSelected}
          showError={submitted}
        />
      ))}
      <Textarea
        label={t('notesLabel')}
        placeholder={t('notesPlaceholder')}
        maxLength={200}
        rows={2}
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
      <div className="flex items-center justify-between gap-3">
        <QuantityStepper value={quantity} onChange={setQuantity} max={MAX_LINE_QUANTITY} min={1} />
        <Button size="lg" className="flex-1" onClick={add} disabled={!item.available}>
          {item.available
            ? t('add', { price: formatMoney(unitPrice * quantity, currency, locale) })
            : t('soldOut')}
        </Button>
      </div>
      {submitted && problem ? (
        <p role="alert" className="text-sm text-danger">
          {t('chooseRequired')}
        </p>
      ) : null}
    </div>
  );
}
