'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { PASSWORD_MIN_LENGTH, staffPasswordSchema } from '@resto/shared';
import type { ManagedStaff } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { FormDialog } from '@/features/admin/FormDialog';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api } from '@/lib/api-client';

export interface PasswordDialogProps {
  member: ManagedStaff | null;
  self: boolean;
  onClose: () => void;
  onDone: (member: ManagedStaff) => void;
}

/** Sets a new password for someone; they are signed out of every device. */
export function PasswordDialog({ member, self, onClose, onDone }: PasswordDialogProps) {
  const t = useTranslations('admin.staff');
  const errorMessage = useApiErrorMessage();
  const [error, setError] = useState<'short' | 'mismatch' | null>(null);

  const reset = useMutation({
    mutationFn: (password: string) => {
      if (!member) throw new Error('No staff member');
      return api.staff.resetPassword(member.id, { password });
    },
    onSuccess: () => {
      if (member) onDone(member);
      onClose();
    },
  });

  function submit(form: FormData) {
    const password = String(form.get('password') ?? '');
    if (!staffPasswordSchema.safeParse(password).success) return setError('short');
    if (password !== form.get('confirm')) return setError('mismatch');
    setError(null);
    reset.mutate(password);
  }

  return (
    <FormDialog
      open={member !== null}
      title={t('passwordTitle', { name: member?.name ?? '' })}
      onClose={onClose}
      onSubmit={submit}
      pending={reset.isPending}
      error={errorMessage(reset.error)}
    >
      <p className="text-sm text-ink-muted">{self ? t('passwordHintSelf') : t('passwordHint')}</p>
      <Input
        name="password"
        type="password"
        label={t('newPassword')}
        required
        minLength={PASSWORD_MIN_LENGTH}
        autoComplete="new-password"
        error={error === 'short' ? t('passwordTooShort', { min: PASSWORD_MIN_LENGTH }) : undefined}
      />
      <Input
        name="confirm"
        type="password"
        label={t('confirmPassword')}
        required
        autoComplete="new-password"
        error={error === 'mismatch' ? t('passwordMismatch') : undefined}
      />
    </FormDialog>
  );
}
