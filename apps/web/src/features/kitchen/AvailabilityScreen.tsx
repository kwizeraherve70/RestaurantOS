'use client';

import { useTranslations } from 'next-intl';

import { StaffShell } from '@/features/auth/StaffShell';
import { Link } from '@/i18n/navigation';

import { AvailabilityBoard } from './AvailabilityBoard';

export function AvailabilityScreen() {
  const t = useTranslations('kitchen');
  return (
    <StaffShell
      title={t('availability.title')}
      variant="kitchen"
      actions={
        <Link
          href="/kitchen"
          className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-surface focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
        >
          {t('availability.back')}
        </Link>
      }
    >
      <AvailabilityBoard />
    </StaffShell>
  );
}
