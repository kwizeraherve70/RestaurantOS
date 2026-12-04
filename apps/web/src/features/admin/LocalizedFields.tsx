'use client';

import { useTranslations } from 'next-intl';

import type { LocalizedText } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';

import { hasError } from './form-helpers';

export interface LocalizedFieldsProps {
  name: string;
  label: string;
  defaultValue?: LocalizedText | null;
  /** English is required whenever the field is. */
  required?: boolean;
  multiline?: boolean;
  errors: ReadonlySet<string>;
}

/** One input per language; English first and required, RW/FR optional (fall back to EN). */
export function LocalizedFields({
  name,
  label,
  defaultValue,
  required,
  multiline,
  errors,
}: LocalizedFieldsProps) {
  const t = useTranslations('admin.form');
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-semibold">{label}</legend>
      {(['en', 'rw', 'fr'] as const).map((locale) => {
        const props = {
          name: `${name}.${locale}`,
          label: t(`language.${locale}`),
          defaultValue: defaultValue?.[locale] ?? '',
          required: required && locale === 'en',
          error:
            hasError(errors, `${name}.${locale}`) || (locale === 'en' && errors.has(name))
              ? t('invalid')
              : undefined,
        };
        return multiline ? (
          <Textarea key={locale} rows={2} {...props} />
        ) : (
          <Input key={locale} {...props} />
        );
      })}
    </fieldset>
  );
}
