import { setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { RequireRole } from '@/features/auth/RequireRole';
import { KitchenScreen } from '@/features/kitchen/KitchenScreen';

interface KitchenPageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function KitchenPage({ params }: KitchenPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequireRole roles={['kitchen', 'manager', 'owner']}>
      <KitchenScreen />
    </RequireRole>
  );
}
