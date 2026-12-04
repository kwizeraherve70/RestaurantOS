'use client';

import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { createMenuItemInputSchema } from '@resto/shared';
import type { Category, CreateMenuItemInput, MenuItem, ModifierGroup } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { FormDialog } from '@/features/admin/FormDialog';
import {
  hasError,
  invalidFields,
  readList,
  readLocalized,
  readOptionalInt,
  readOptionalLocalized,
  readString,
} from '@/features/admin/form-helpers';
import { LocalizedFields } from '@/features/admin/LocalizedFields';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api } from '@/lib/api-client';
import { fromMajorUnits, toMajorUnits } from '@/lib/format';
import { localize } from '@/lib/localize';

export interface ItemDialogProps {
  /** `categoryId` preselects the category when adding; `item` edits. */
  target: { categoryId?: string; item?: MenuItem } | null;
  categories: readonly Category[];
  groups: readonly ModifierGroup[];
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}

export function ItemDialog({
  target,
  categories,
  groups,
  currency,
  onClose,
  onSaved,
}: ItemDialogProps) {
  const t = useTranslations('admin.menu');
  const tForm = useTranslations('admin.form');
  const locale = useLocale();
  const errorMessage = useApiErrorMessage();
  const [errors, setErrors] = useState<ReadonlySet<string>>(new Set());
  const item = target?.item;

  const save = useMutation({
    mutationFn: (input: CreateMenuItemInput) =>
      item ? api.menu.updateItem(item.id, input) : api.menu.createItem(input),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  function submit(form: FormData) {
    const price = fromMajorUnits(readString(form, 'price'), currency);
    const imageUrl = readString(form, 'imageUrl');
    const prepStation = readString(form, 'prepStation');
    const parsed = createMenuItemInputSchema.safeParse({
      categoryId: readString(form, 'categoryId'),
      name: readLocalized(form, 'name'),
      description: readOptionalLocalized(form, 'description'),
      price,
      imageUrl: imageUrl || null,
      tags: readList(form, 'tags'),
      allergens: readList(form, 'allergens'),
      prepStation: prepStation || null,
      sortOrder: readOptionalInt(form, 'sortOrder') ?? undefined,
      available: form.get('available') === 'on',
      visible: form.get('visible') === 'on',
      modifierGroupIds: form
        .getAll('modifierGroupIds')
        .filter((value) => typeof value === 'string'),
    });
    if (!parsed.success) {
      setErrors(invalidFields(parsed.error));
      return;
    }
    setErrors(new Set());
    save.mutate(parsed.data);
  }

  const invalid = (field: string) => (hasError(errors, field) ? tForm('invalid') : undefined);

  return (
    <FormDialog
      open={target !== null}
      title={item ? t('editItem') : t('addItem')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      error={errorMessage(save.error)}
    >
      <Select
        name="categoryId"
        label={t('category')}
        required
        defaultValue={item?.categoryId ?? target?.categoryId ?? categories[0]?.id}
        error={invalid('categoryId')}
      >
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {localize(category.name, locale)}
          </option>
        ))}
      </Select>
      <LocalizedFields
        name="name"
        label={tForm('name')}
        defaultValue={item?.name}
        required
        errors={errors}
      />
      <LocalizedFields
        name="description"
        label={t('description')}
        defaultValue={item?.description}
        multiline
        errors={errors}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          name="price"
          inputMode="decimal"
          required
          label={t('price', { currency })}
          defaultValue={item ? toMajorUnits(item.price, currency) : ''}
          error={invalid('price')}
        />
        <Input
          name="sortOrder"
          type="number"
          inputMode="numeric"
          min={0}
          label={tForm('sortOrder')}
          defaultValue={item?.sortOrder ?? 0}
          error={invalid('sortOrder')}
        />
      </div>
      <Input
        name="prepStation"
        label={t('prepStation')}
        placeholder={t('prepStationPlaceholder')}
        defaultValue={item?.prepStation ?? ''}
        error={invalid('prepStation')}
      />
      <Input
        name="tags"
        label={t('tags')}
        placeholder={t('tagsPlaceholder')}
        defaultValue={item?.tags.join(', ') ?? ''}
        error={invalid('tags')}
      />
      <Input
        name="allergens"
        label={t('allergens')}
        placeholder={t('allergensPlaceholder')}
        defaultValue={item?.allergens.join(', ') ?? ''}
        error={invalid('allergens')}
      />
      <Input
        name="imageUrl"
        type="url"
        inputMode="url"
        label={t('imageUrl')}
        placeholder="https://"
        defaultValue={item?.imageUrl ?? ''}
        error={invalid('imageUrl')}
      />
      {groups.length > 0 ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-semibold">{t('optionGroups')}</legend>
          {groups.map((group) => (
            <label key={group.id} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                name="modifierGroupIds"
                value={group.id}
                defaultChecked={item?.modifierGroupIds.includes(group.id) ?? false}
                className="size-5 accent-brand"
              />
              {localize(group.name, locale)}
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="flex flex-wrap gap-x-6">
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name="available"
            defaultChecked={item?.available ?? true}
            className="size-5 accent-brand"
          />
          {tForm('available')}
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name="visible"
            defaultChecked={item?.visible ?? true}
            className="size-5 accent-brand"
          />
          {tForm('visibleToGuests')}
        </label>
      </div>
    </FormDialog>
  );
}
