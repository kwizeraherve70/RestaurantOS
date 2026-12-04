'use client';

import { useTranslations } from 'next-intl';

import { Switch } from '@/components/ui/Switch';
import { StaffShell } from '@/features/auth/StaffShell';
import { Link } from '@/i18n/navigation';
import { useAlertSound } from '@/lib/useAlertSound';

import { KitchenBoard } from './KitchenBoard';

export function KitchenScreen() {
  const t = useTranslations('kitchen');
  const sound = useAlertSound('resto-kitchen-sound');
  return (
    <StaffShell
      title={t('title')}
      variant="kitchen"
      actions={
        <>
          <Switch checked={sound.enabled} onChange={sound.setEnabled} label={t('sound')} />
          <Link
            href="/kitchen/availability"
            className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-surface focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
          >
            {t('availability.link')}
          </Link>
        </>
      }
    >
      <KitchenBoard onNewOrder={sound.play} />
    </StaffShell>
  );
}
