import { setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { RequireRole } from '@/features/auth/RequireRole';
import { AvailabilityScreen } from '@/features/kitchen/AvailabilityScreen';

interface AvailabilityPageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function AvailabilityPage({ params }: AvailabilityPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequireRole roles={['kitchen', 'manager', 'owner']}>
      <AvailabilityScreen />
    </RequireRole>
  );
}
