'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { updateTableInputSchema } from '@resto/shared';
import type { ManagedTable, UpdateTableInput } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { FormDialog } from '@/features/admin/FormDialog';
import {
  hasError,
  invalidFields,
  readOptionalInt,
  readString,
} from '@/features/admin/form-helpers';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api, queryKeys } from '@/lib/api-client';

export interface TableDialogProps {
  target: { table?: ManagedTable } | null;
  onClose: () => void;
  onSaved: () => void;
}

export function TableDialog({ target, onClose, onSaved }: TableDialogProps) {
  const t = useTranslations('admin.tables');
  const tForm = useTranslations('admin.form');
  const errorMessage = useApiErrorMessage();
  const [errors, setErrors] = useState<ReadonlySet<string>>(new Set());
  const table = target?.table;
  const waiters = useQuery({
    queryKey: queryKeys.staff('waiter'),
    queryFn: () => api.staff.list('waiter'),
    enabled: target !== null,
  });

  const save = useMutation({
    mutationFn: (input: UpdateTableInput) =>
      table
        ? api.tables.update(table.id, input)
        : api.tables.create({ ...input, label: input.label ?? '' }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  function submit(form: FormData) {
    const zone = readString(form, 'zone');
    const waiter = readString(form, 'assignedWaiterId');
    const parsed = updateTableInputSchema.required({ label: true }).safeParse({
      label: readString(form, 'label'),
      zone: zone || null,
      seats: readOptionalInt(form, 'seats'),
      assignedWaiterId: waiter || null,
      ...(table ? { active: form.get('active') === 'on' } : {}),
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
      title={table ? t('edit', { label: table.label }) : t('add')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      error={errorMessage(save.error)}
    >
      <Input
        name="label"
        label={t('label')}
        required
        maxLength={20}
        defaultValue={table?.label ?? ''}
        error={invalid('label')}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          name="zone"
          label={t('zone')}
          placeholder={t('zonePlaceholder')}
          defaultValue={table?.zone ?? ''}
          error={invalid('zone')}
        />
        <Input
          name="seats"
          type="number"
          inputMode="numeric"
          min={1}
          label={t('seats')}
          defaultValue={table?.seats ?? ''}
          error={invalid('seats')}
        />
      </div>
      <Select
        name="assignedWaiterId"
        label={t('waiter')}
        defaultValue={table?.assignedWaiter?.id ?? ''}
        error={invalid('assignedWaiterId')}
      >
        <option value="">{t('noWaiter')}</option>
        {(waiters.data?.staff ?? []).map((waiter) => (
          <option key={waiter.id} value={waiter.id}>
            {waiter.name}
          </option>
        ))}
        {/* Keep a currently assigned waiter selectable even if they no longer show up. */}
        {table?.assignedWaiter &&
        !waiters.data?.staff.some((w) => w.id === table.assignedWaiter?.id) ? (
          <option value={table.assignedWaiter.id}>{table.assignedWaiter.name}</option>
        ) : null}
      </Select>
      {table ? (
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name="active"
            defaultChecked={table.active}
            className="size-5 accent-brand"
          />
          {t('active')}
        </label>
      ) : null}
    </FormDialog>
  );
}
