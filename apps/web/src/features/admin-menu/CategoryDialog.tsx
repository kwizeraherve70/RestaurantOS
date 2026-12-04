'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { createCategoryInputSchema } from '@resto/shared';
import type { Category } from '@resto/shared';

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

export interface CategoryDialogProps {
  /** null = closed; `{}` = create; `{ category }` = edit. */
  target: { category?: Category } | null;
  onClose: () => void;
  onSaved: () => void;
}

export function CategoryDialog({ target, onClose, onSaved }: CategoryDialogProps) {
  const t = useTranslations('admin.menu');
  const tForm = useTranslations('admin.form');
  const errorMessage = useApiErrorMessage();
  const [errors, setErrors] = useState<ReadonlySet<string>>(new Set());
  const category = target?.category;

  const save = useMutation({
    mutationFn: (input: ReturnType<typeof createCategoryInputSchema.parse>) =>
      category ? api.menu.updateCategory(category.id, input) : api.menu.createCategory(input),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  function submit(form: FormData) {
    const parsed = createCategoryInputSchema.safeParse({
      name: readLocalized(form, 'name'),
      sortOrder: readOptionalInt(form, 'sortOrder') ?? undefined,
      visible: form.get('visible') === 'on',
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
      title={category ? t('editCategory') : t('addCategory')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      error={errorMessage(save.error)}
    >
      <LocalizedFields
        name="name"
        label={tForm('name')}
        defaultValue={category?.name}
        required
        errors={errors}
      />
      <Input
        name="sortOrder"
        type="number"
        inputMode="numeric"
        min={0}
        label={tForm('sortOrder')}
        defaultValue={category?.sortOrder ?? 0}
        error={hasError(errors, 'sortOrder') ? tForm('invalid') : undefined}
      />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          name="visible"
          defaultChecked={category?.visible ?? true}
          className="size-5 accent-brand"
        />
        {tForm('visibleToGuests')}
      </label>
    </FormDialog>
  );
}
