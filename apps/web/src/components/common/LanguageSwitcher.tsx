'use client';

import { useLocale, useTranslations } from 'next-intl';

import { LOCALES } from '@resto/shared';

import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

export function LanguageSwitcher() {
  const t = useTranslations('common.language');
  const current = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t('label')}>
      <ul className="flex gap-1">
        {LOCALES.map((locale) => (
          <li key={locale}>
            <Link
              href={pathname}
              locale={locale}
              lang={locale}
              aria-current={locale === current ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full px-3 text-sm',
                'focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none',
                locale === current
                  ? 'bg-ink font-semibold text-surface'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              {t(locale)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
