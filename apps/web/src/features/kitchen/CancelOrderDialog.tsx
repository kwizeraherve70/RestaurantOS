'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Textarea } from '@/components/ui/Textarea';

export interface CancelOrderDialogProps {
  orderNumber: number | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  pending: boolean;
  /** Message namespace; the admin order screen says "cancel" rather than "reject". */
  messages?: 'kitchen.cancel' | 'admin.orders.cancel';
}

/** Staff must give a reason to cancel; it is shown to the guest and audited. */
export function CancelOrderDialog({
  orderNumber,
  onClose,
  onConfirm,
  pending,
  messages = 'kitchen.cancel',
}: CancelOrderDialogProps) {
  const t = useTranslations(messages);
  const tCommon = useTranslations('common');
  const [reason, setReason] = useState('');
  const [showError, setShowError] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim()) {
      setShowError(true);
      return;
    }
    onConfirm(reason.trim());
  }

  return (
    <Dialog
      open={orderNumber !== null}
      onClose={onClose}
      title={t('title', { number: orderNumber ?? 0 })}
      closeLabel={tCommon('actions.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Textarea
          label={t('reason')}
          placeholder={t('reasonPlaceholder')}
          required
          autoFocus
          maxLength={300}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          error={showError ? t('reasonRequired') : undefined}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tCommon('actions.back')}
          </Button>
          <Button type="submit" variant="danger" disabled={pending}>
            {t('confirm')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
