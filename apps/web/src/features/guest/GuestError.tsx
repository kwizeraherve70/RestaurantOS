'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/Button';
import { ApiError } from '@/lib/api-client';

import { useGuest } from './GuestSessionProvider';

export interface GuestErrorProps {
  error: unknown;
  onRetry: () => void;
}

/** Error block for guest screens; a closed table session offers to start a new one. */
export function GuestError({ error, onRetry }: GuestErrorProps) {
  const t = useTranslations('customer.session');
  const tCommon = useTranslations('common');
  const { rejoin } = useGuest();
  const ended = error instanceof ApiError && error.status === 401;
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface-raised p-5"
    >
      <p>{ended ? t('endedBody') : tCommon('errors.generic')}</p>
      <Button variant="secondary" onClick={ended ? rejoin : onRetry}>
        {ended ? t('startAgain') : tCommon('actions.retry')}
      </Button>
    </div>
  );
}
