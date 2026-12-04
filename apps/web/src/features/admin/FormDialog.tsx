'use client';

import { useTranslations } from 'next-intl';
import type { FormEvent, ReactNode } from 'react';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';

export interface FormDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  onSubmit: (form: FormData) => void;
  pending: boolean;
  /** Error from the API (e.g. a conflict), shown above the buttons. */
  error: string | null;
  children: ReactNode;
}

/** Dialog wrapping a form; focus moves to the first invalid field after a failed submit. */
export function FormDialog({
  open,
  title,
  onClose,
  onSubmit,
  pending,
  error,
  children,
}: FormDialogProps) {
  const t = useTranslations('common.actions');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    onSubmit(new FormData(form));
    // Field errors render on the next frame; then focus the first one.
    requestAnimationFrame(() => {
      form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }

  return (
    <Dialog open={open} onClose={onClose} title={title} closeLabel={t('close')}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {children}
        {error ? (
          <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? t('saving') : t('save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
