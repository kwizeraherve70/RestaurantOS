'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/Button';

export interface WaiterAlert {
  id: string;
  kind: 'ready' | 'request';
  text: string;
}

export interface WaiterAlertsProps {
  alerts: readonly WaiterAlert[];
  onDismiss: (id: string) => void;
}

/** Banner list of new ready orders and requests; announced to screen readers. */
export function WaiterAlerts({ alerts, onDismiss }: WaiterAlertsProps) {
  const t = useTranslations('common.actions');
  return (
    <div aria-live="assertive" className="flex flex-col gap-2">
      {alerts.map((alert) => (
        <div
          key={alert.id}
          role="alert"
          className={
            alert.kind === 'ready'
              ? 'flex items-center justify-between gap-3 rounded-xl border-2 border-status-ready bg-surface-raised px-4 py-2 font-semibold text-status-ready'
              : 'flex items-center justify-between gap-3 rounded-xl border-2 border-status-new bg-surface-raised px-4 py-2 font-semibold text-status-new'
          }
        >
          <span>{alert.text}</span>
          <Button variant="ghost" size="sm" onClick={() => onDismiss(alert.id)}>
            {t('dismiss')}
          </Button>
        </div>
      ))}
    </div>
  );
}
