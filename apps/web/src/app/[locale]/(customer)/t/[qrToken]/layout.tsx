import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';

import { GuestSessionProvider } from '@/features/guest/GuestSessionProvider';
import { routing } from '@/i18n/routing';

interface GuestLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string; qrToken: string }>;
}

export default async function GuestLayout({ children, params }: GuestLayoutProps) {
  const { locale, qrToken } = await params;
  // The root layout already 404s unknown locales.
  if (hasLocale(routing.locales, locale)) setRequestLocale(locale);
  return <GuestSessionProvider qrToken={qrToken}>{children}</GuestSessionProvider>;
}
