'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { GUEST_ASSISTANCE_TYPES } from '@resto/shared';
import type { GuestAssistanceType } from '@resto/shared';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Textarea } from '@/components/ui/Textarea';
import { api, queryKeys } from '@/lib/api-client';

import { GuestError } from './GuestError';

export interface AssistanceSheetProps {
  open: boolean;
  onClose: () => void;
}

/** Call a waiter, ask for the bill or for help; shows the table's active requests. */
export function AssistanceSheet({ open, onClose }: AssistanceSheetProps) {
  const t = useTranslations('customer.assistance');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');

  const requests = useQuery({
    queryKey: queryKeys.guestRequests,
    queryFn: api.service.listMine,
    enabled: open,
    retry: false,
  });
  const create = useMutation({
    mutationFn: (type: GuestAssistanceType) => api.service.create({ type, note }),
    onSuccess: () => {
      setNote('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.guestRequests });
    },
  });

  const active = (requests.data?.requests ?? []).filter((request) => request.status !== 'RESOLVED');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('title')}
      closeLabel={tCommon('actions.close')}
      variant="sheet"
    >
      <div className="flex flex-col gap-4">
        {active.length > 0 ? (
          <ul aria-live="polite" className="flex flex-col gap-2">
            {active.map((request) => (
              <li
                key={request.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2"
              >
                <span>{t(`types.${request.type === 'AI_HANDOFF' ? 'HELP' : request.type}`)}</span>
                <Badge tone={request.status === 'ACKNOWLEDGED' ? 'ready' : 'new'}>
                  {request.status === 'ACKNOWLEDGED' ? t('status.onTheWay') : t('status.sent')}
                </Badge>
              </li>
            ))}
          </ul>
        ) : null}
        {requests.error ? (
          <GuestError error={requests.error} onRetry={() => void requests.refetch()} />
        ) : null}
        <Textarea
          label={t('noteLabel')}
          placeholder={t('notePlaceholder')}
          maxLength={300}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="grid gap-2">
          {GUEST_ASSISTANCE_TYPES.map((type) => (
            <Button
              key={type}
              size="lg"
              variant={type === 'CALL_WAITER' ? 'primary' : 'secondary'}
              disabled={create.isPending}
              onClick={() => create.mutate(type)}
            >
              {t(`actions.${type}`)}
            </Button>
          ))}
        </div>
        {create.isSuccess ? (
          <p role="status" className="text-sm text-status-ready">
            {t('sent')}
          </p>
        ) : null}
        {create.error ? <GuestError error={create.error} onRetry={() => create.reset()} /> : null}
      </div>
    </Dialog>
  );
}
