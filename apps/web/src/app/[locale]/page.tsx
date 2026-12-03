import { getTranslations, setRequestLocale } from 'next-intl/server';

import type { Locale } from '@resto/shared';

import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { Link } from '@/i18n/navigation';

interface HomePageProps {
  params: Promise<{ locale: Locale }>;
}

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('customer.landing');

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-12">
      <LanguageSwitcher />
      <h1 className="font-display text-3xl font-semibold">{t('title')}</h1>
      <p className="text-lg text-ink-muted">{t('body')}</p>
      <Link
        href="/login"
        className="self-start text-sm text-ink-muted underline underline-offset-4 hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        {t('staffLink')}
      </Link>
    </main>
  );
}
