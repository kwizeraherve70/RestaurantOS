'use client';

import { useTranslations } from 'next-intl';

export interface QuantityStepperProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
}

export function QuantityStepper({ value, onChange, min, max }: QuantityStepperProps) {
  const t = useTranslations('customer.item');
  const button =
    'inline-flex size-11 items-center justify-center rounded-full border border-line text-xl focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none disabled:opacity-40';
  return (
    <div className="flex items-center gap-2" role="group" aria-label={t('quantity')}>
      <button
        type="button"
        className={button}
        onClick={() => onChange(value - 1)}
        disabled={value <= min}
        aria-label={t('decrease')}
      >
        <span aria-hidden="true">−</span>
      </button>
      <output aria-live="polite" className="w-8 text-center text-lg font-semibold tabular-nums">
        {value}
      </output>
      <button
        type="button"
        className={button}
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label={t('increase')}
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );
}
