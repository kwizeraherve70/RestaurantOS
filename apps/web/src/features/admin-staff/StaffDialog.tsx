'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  createStaffInputSchema,
  manageableRoles,
  PASSWORD_MIN_LENGTH,
  updateStaffInputSchema,
} from '@resto/shared';
import type { CreateStaffInput, ManagedStaff, Role, UpdateStaffInput } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { FormDialog } from '@/features/admin/FormDialog';
import { hasError, invalidFields, readString } from '@/features/admin/form-helpers';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api } from '@/lib/api-client';

export interface StaffDialogProps {
  /** `{}` adds an account; `{ member }` edits one; null is closed. */
  target: { member?: ManagedStaff } | null;
  actor: { id: string; role: Role };
  onClose: () => void;
  onSaved: () => void;
}

export function StaffDialog({ target, actor, onClose, onSaved }: StaffDialogProps) {
  const t = useTranslations('admin.staff');
  const tForm = useTranslations('admin.form');
  const tRoles = useTranslations('common.auth.roles');
  const errorMessage = useApiErrorMessage();
  const [errors, setErrors] = useState<ReadonlySet<string>>(new Set());
  const member = target?.member;
  const self = member?.id === actor.id;
  // Nobody changes their own role, so editing yourself keeps the role fixed.
  const roles: readonly Role[] = self && member ? [member.role] : manageableRoles(actor.role);

  const save = useMutation({
    mutationFn: (input: CreateStaffInput | UpdateStaffInput) =>
      member ? api.staff.update(member.id, input) : api.staff.create(input as CreateStaffInput),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });

  function submit(form: FormData) {
    const fields = {
      name: readString(form, 'name'),
      email: readString(form, 'email'),
      phone: readString(form, 'phone'),
      // A disabled select is not submitted; your own role is never sent.
      role: self ? undefined : readString(form, 'role'),
    };
    const parsed = member
      ? updateStaffInputSchema.safeParse(fields)
      : createStaffInputSchema.safeParse({ ...fields, password: form.get('password') });
    if (!parsed.success) {
      setErrors(invalidFields(parsed.error));
      return;
    }
    setErrors(new Set());
    save.mutate(parsed.data);
  }

  const invalid = (field: string, message = tForm('invalid')) =>
    hasError(errors, field) ? message : undefined;

  return (
    <FormDialog
      open={target !== null}
      title={member ? t('edit', { name: member.name }) : t('add')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      error={errorMessage(save.error)}
    >
      <Input
        name="name"
        label={t('name')}
        required
        maxLength={80}
        autoComplete="off"
        defaultValue={member?.name ?? ''}
        error={invalid('name')}
      />
      <Input
        name="email"
        type="email"
        label={t('email')}
        required
        maxLength={160}
        autoComplete="off"
        defaultValue={member?.email ?? ''}
        error={invalid('email', t('emailInvalid'))}
      />
      <Input
        name="phone"
        type="tel"
        label={t('phone')}
        maxLength={30}
        autoComplete="off"
        defaultValue={member?.phone ?? ''}
        error={invalid('phone')}
      />
      <Select
        name="role"
        label={t('role')}
        required
        disabled={self}
        defaultValue={member?.role ?? 'waiter'}
        error={invalid('role')}
      >
        {roles.map((role) => (
          <option key={role} value={role}>
            {tRoles(role)}
          </option>
        ))}
      </Select>
      {self ? <p className="text-sm text-ink-muted">{t('ownRoleLocked')}</p> : null}
      {member ? null : (
        <Input
          name="password"
          type="password"
          label={t('firstPassword')}
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          error={invalid('password', t('passwordTooShort', { min: PASSWORD_MIN_LENGTH }))}
        />
      )}
      {member ? null : <p className="text-sm text-ink-muted">{t('firstPasswordHint')}</p>}
    </FormDialog>
  );
}
