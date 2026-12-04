import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';

import { AdminLayout } from '@/features/admin/AdminLayout';
import { routing } from '@/i18n/routing';

interface AdminRouteLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function AdminRouteLayout({ children, params }: AdminRouteLayoutProps) {
  const { locale } = await params;
  // The root layout already 404s unknown locales.
  if (hasLocale(routing.locales, locale)) setRequestLocale(locale);
  return <AdminLayout>{children}</AdminLayout>;
}
