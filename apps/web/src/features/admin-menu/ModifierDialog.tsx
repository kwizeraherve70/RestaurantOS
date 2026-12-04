'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { createModifierInputSchema } from '@resto/shared';
import type { CreateModifierInput, Modifier } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { FormDialog } from '@/features/admin/FormDialog';
import { hasError, invalidFields, readLocalized, readString } from '@/features/admin/form-helpers';
import { LocalizedFields } from '@/features/admin/LocalizedFields';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api } from '@/lib/api-client';
import { fromMajorUnits, toMajorUnits } from '@/lib/format';

export interface ModifierDialogProps {
  /** `groupId` to add an option; `modifier` to edit one. */
  target: { groupId: string; modifier?: Modifier } | null;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}

export function ModifierDialog({ target, currency, onClose, onSaved }: ModifierDialogProps) {
  const t = useTranslations('admin.menu');
  const tForm = useTranslations('admin.form');
  const errorMessage = useApiErrorMessage();
  const [errors, setErrors] = useState<ReadonlySet<string>>(new Set());
  const modifier = target?.modifier;

  const save = useMutation({
    mutationFn: (input: CreateModifierInput) =>
      modifier
        ? api.menu.updateModifier(modifier.id, input)
        : api.menu.createModifier(target?.groupId ?? '', input),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  function submit(form: FormData) {
    const delta = readString(form, 'priceDelta');
    const parsed = createModifierInputSchema.safeParse({
      name: readLocalized(form, 'name'),
      priceDelta: delta === '' ? 0 : fromMajorUnits(delta, currency),
      available: form.get('available') === 'on',
    });
    if (!parsed.success) {
      setErrors(invalidFields(parsed.error));
      return;
    }
    setErrors(new Set());
    save.mutate(parsed.data);
  }

  return (
    <FormDialog
      open={target !== null}
      title={modifier ? t('editOption') : t('addOption')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      error={errorMessage(save.error)}
    >
      <LocalizedFields
        name="name"
        label={tForm('name')}
        defaultValue={modifier?.name}
        required
        errors={errors}
      />
      <Input
        name="priceDelta"
        inputMode="decimal"
        label={t('priceDelta', { currency })}
        defaultValue={modifier ? toMajorUnits(modifier.priceDelta, currency) : '0'}
        error={hasError(errors, 'priceDelta') ? tForm('invalid') : undefined}
      />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          name="available"
          defaultChecked={modifier?.available ?? true}
          className="size-5 accent-brand"
        />
        {tForm('available')}
      </label>
    </FormDialog>
  );
}
