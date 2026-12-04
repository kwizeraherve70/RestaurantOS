'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { API_ERROR_CODES, MANUAL_PAYMENT_METHODS, orderBalance } from '@resto/shared';
import type { ManualPaymentMethod, Order } from '@resto/shared';

import { Input } from '@/components/ui/Input';
import { FormDialog } from '@/features/admin/FormDialog';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api, ApiError, queryKeys } from '@/lib/api-client';

export interface RecordPaymentDialogProps {
  order: Order;
  onClose: () => void;
}

/** Cash, mobile money or card-terminal payment taken at the table. */
export function RecordPaymentDialog({ order, onClose }: RecordPaymentDialogProps) {
  const t = useTranslations('waiter.payments');
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const due = orderBalance(order);
  const [method, setMethod] = useState<ManualPaymentMethod>('CASH');
  const [amount, setAmount] = useState(String(due));
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState(false);

  const record = useMutation({
    mutationFn: () =>
      api.payments.record(order.id, {
        method,
        amount: Number(amount),
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.payments });
      onClose();
    },
  });

  const value = Number(amount);
  const amountOk = Number.isInteger(value) && value >= 1 && value <= due;
  const error =
    record.error instanceof ApiError && record.error.code === API_ERROR_CODES.nothingToPay
      ? t('alreadyPaid')
      : errorMessage(record.error);

  return (
    <FormDialog
      open
      title={t('dialogTitle', { number: order.number })}
      onClose={onClose}
      pending={record.isPending}
      error={error}
      onSubmit={() => {
        setInvalid(!amountOk);
        if (amountOk) record.mutate();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('method')}</legend>
        <div className="flex flex-wrap gap-2">
          {MANUAL_PAYMENT_METHODS.map((value) => (
            <label
              key={value}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 has-[:checked]:border-brand has-[:checked]:bg-brand/10"
            >
              <input
                type="radio"
                name="method"
                className="size-4 accent-brand"
                checked={method === value}
                onChange={() => setMethod(value)}
              />
              {t(`methods.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Input
        label={t('amount', { currency: order.currency })}
        type="number"
        inputMode="numeric"
        min={1}
        max={due}
        required
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        error={invalid && !amountOk ? t('amountInvalid', { max: due }) : undefined}
      />
      {method === 'CASH' ? null : (
        <Input
          label={t('note')}
          placeholder={t('notePlaceholder')}
          maxLength={200}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      )}
    </FormDialog>
  );
}
