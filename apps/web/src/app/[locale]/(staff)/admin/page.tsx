import { getTranslations, setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { RequireRole } from '@/features/auth/RequireRole';
import { StaffShell } from '@/features/auth/StaffShell';

interface AdminPageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function AdminPage({ params }: AdminPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('admin');

  return (
    <RequireRole roles={['manager', 'owner']}>
      <StaffShell title={t('title')}>
        <EmptyState title={t('placeholder')} />
      </StaffShell>
    </RequireRole>
  );
}
