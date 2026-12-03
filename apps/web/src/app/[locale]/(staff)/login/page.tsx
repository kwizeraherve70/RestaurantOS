import { getTranslations, setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { LoginForm } from '@/features/auth/LoginForm';

interface LoginPageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function LoginPage({ params }: LoginPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('common.auth.login');

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-12">
      <LanguageSwitcher />
      <div className="rounded-2xl border border-line bg-surface-raised p-6">
        <h1 className="font-display text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-1 mb-6 text-sm text-ink-muted">{t('subtitle')}</p>
        <LoginForm />
      </div>
    </main>
  );
}
