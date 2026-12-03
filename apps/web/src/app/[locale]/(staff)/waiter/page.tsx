import { getTranslations, setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { RequireRole } from '@/features/auth/RequireRole';
import { StaffShell } from '@/features/auth/StaffShell';

interface WaiterPageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function WaiterPage({ params }: WaiterPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('waiter');

  return (
    <RequireRole roles={['waiter', 'manager', 'owner']}>
      <StaffShell title={t('title')}>
        <EmptyState title={t('placeholder')} />
      </StaffShell>
    </RequireRole>
  );
}
