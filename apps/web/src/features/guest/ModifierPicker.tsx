'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { ModifierGroup } from '@resto/shared';

import { formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

export interface ModifierPickerProps {
  group: ModifierGroup;
  currency: string;
  selected: readonly string[];
  onChange: (selected: string[]) => void;
  showError: boolean;
}

/** One option group: radios when exactly one may be chosen, checkboxes otherwise. */
export function ModifierPicker({
  group,
  currency,
  selected,
  onChange,
  showError,
}: ModifierPickerProps) {
  const t = useTranslations('customer.item');
  const locale = useLocale();
  const single = group.maxSelect === 1;
  const chosenHere = group.modifiers.filter((modifier) => selected.includes(modifier.id));
  const missing = chosenHere.length < group.minSelect;
  const hint =
    group.minSelect > 0
      ? single
        ? t('chooseOne')
        : t('chooseBetween', { min: group.minSelect, max: group.maxSelect })
      : t('chooseUpTo', { max: group.maxSelect });

  function toggle(id: string) {
    const others = selected.filter((value) => !group.modifiers.some((m) => m.id === value));
    if (single) {
      onChange([...others, id]);
      return;
    }
    const mine = chosenHere.map((modifier) => modifier.id);
    const next = mine.includes(id) ? mine.filter((value) => value !== id) : [...mine, id];
    if (next.length > group.maxSelect) return;
    onChange([...others, ...next]);
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 flex w-full items-baseline justify-between gap-2">
        <span className="font-semibold">{localize(group.name, locale)}</span>
        <span className={showError && missing ? 'text-sm text-danger' : 'text-sm text-ink-muted'}>
          {group.minSelect > 0 ? `${t('required')} · ` : ''}
          {hint}
        </span>
      </legend>
      {group.modifiers.map((modifier) => {
        const checked = selected.includes(modifier.id);
        const atMax = !single && !checked && chosenHere.length >= group.maxSelect;
        return (
          <label
            key={modifier.id}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand"
          >
            <input
              type={single ? 'radio' : 'checkbox'}
              name={`group-${group.id}`}
              checked={checked}
              disabled={!modifier.available || atMax}
              onChange={() => toggle(modifier.id)}
              className="size-5 accent-brand"
            />
            <span className="flex-1">{localize(modifier.name, locale)}</span>
            <span className="text-sm text-ink-muted tabular-nums">
              {!modifier.available
                ? t('soldOut')
                : modifier.priceDelta !== 0
                  ? `${modifier.priceDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(modifier.priceDelta), currency, locale)}`
                  : ''}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
