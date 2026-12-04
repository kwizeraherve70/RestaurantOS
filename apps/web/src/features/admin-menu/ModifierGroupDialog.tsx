'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { createModifierGroupInputSchema } from '@resto/shared';
import type { CreateModifierGroupInput, ModifierGroup } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { FormDialog } from '@/features/admin/FormDialog';
import {
  hasError,
  invalidFields,
  readLocalized,
  readOptionalInt,
} from '@/features/admin/form-helpers';
import { LocalizedFields } from '@/features/admin/LocalizedFields';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api } from '@/lib/api-client';

export interface ModifierGroupDialogProps {
  target: { group?: ModifierGroup } | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ModifierGroupDialog({ target, onClose, onSaved }: ModifierGroupDialogProps) {
  const t = useTranslations('admin.menu');
  const tForm = useTranslations('admin.form');
  const errorMessage = useApiErrorMessage();
  const [errors, setErrors] = useState<ReadonlySet<string>>(new Set());
  const group = target?.group;

  const save = useMutation({
    mutationFn: (input: CreateModifierGroupInput) =>
      group ? api.menu.updateModifierGroup(group.id, input) : api.menu.createModifierGroup(input),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  function submit(form: FormData) {
    const parsed = createModifierGroupInputSchema.safeParse({
      name: readLocalized(form, 'name'),
      minSelect: readOptionalInt(form, 'minSelect'),
      maxSelect: readOptionalInt(form, 'maxSelect'),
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
      title={group ? t('editGroup') : t('addGroup')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      error={errorMessage(save.error)}
    >
      <LocalizedFields
        name="name"
        label={tForm('name')}
        defaultValue={group?.name}
        required
        errors={errors}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          name="minSelect"
          type="number"
          inputMode="numeric"
          min={0}
          required
          label={t('minSelect')}
          defaultValue={group?.minSelect ?? 0}
          error={hasError(errors, 'minSelect') ? t('boundsInvalid') : undefined}
        />
        <Input
          name="maxSelect"
          type="number"
          inputMode="numeric"
          min={1}
          required
          label={t('maxSelect')}
          defaultValue={group?.maxSelect ?? 1}
          error={hasError(errors, 'maxSelect') ? t('boundsInvalid') : undefined}
        />
      </div>
      <p className="text-sm text-ink-muted">{t('boundsHelp')}</p>
    </FormDialog>
  );
}
