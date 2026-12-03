import { getTranslations, setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { RequireRole } from '@/features/auth/RequireRole';
import { StaffShell } from '@/features/auth/StaffShell';

interface KitchenPageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function KitchenPage({ params }: KitchenPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('kitchen');

  return (
    <RequireRole roles={['kitchen', 'manager', 'owner']}>
      <StaffShell title={t('title')}>
        <EmptyState title={t('placeholder')} />
      </StaffShell>
    </RequireRole>
  );
}
