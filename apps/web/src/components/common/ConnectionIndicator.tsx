'use client';

import { useTranslations } from 'next-intl';

import { cn } from '@/lib/cn';

import { useConnectionStatus } from './RealtimeProvider';

const tone = {
  connecting: 'bg-ink-muted',
  online: 'bg-status-ready',
  reconnecting: 'bg-status-preparing',
  offline: 'bg-danger',
} as const;

export interface ConnectionIndicatorProps {
  className?: string;
}

/** Live-update status for staff screens: label + colour, never colour alone. */
export function ConnectionIndicator({ className }: ConnectionIndicatorProps) {
  const t = useTranslations('common.connection');
  const status = useConnectionStatus();
  return (
    <p role="status" className={cn('inline-flex items-center gap-2 text-sm', className)}>
      <span aria-hidden="true" className={cn('size-2.5 rounded-full', tone[status])} />
      {t(status)}
    </p>
  );
}
