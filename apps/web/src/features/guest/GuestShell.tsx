'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { Button } from '@/components/ui/Button';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

import { AssistanceSheet } from './AssistanceSheet';
import { useGuest } from './GuestSessionProvider';
import { useGuestRealtime } from './useGuestRealtime';
import { useRestaurant } from './useRestaurant';

export interface GuestShellProps {
  children: ReactNode;
  /** Sticky bar at the bottom (cart bar on the menu). */
  bottomBar?: ReactNode;
}

export function GuestShell({ children, bottomBar }: GuestShellProps) {
  const t = useTranslations('customer');
  const { qrToken, guest } = useGuest();
  const restaurant = useRestaurant();
  const pathname = usePathname();
  const [assistanceOpen, setAssistanceOpen] = useState(false);
  useGuestRealtime();
  const base = `/t/${qrToken}`;
  const tabs = [
    { href: base, label: t('nav.menu') },
    { href: `${base}/orders`, label: t('nav.orders') },
  ];

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="border-b border-line bg-surface-raised px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-2xl font-semibold">{restaurant.data?.name ?? ' '}</p>
            <p className="text-sm text-ink-muted">
              {t('session.table', { label: guest.table.label })}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setAssistanceOpen(true)}>
            {t('assistance.open')}
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <nav aria-label={t('nav.label')}>
            <ul className="flex gap-1">
              {tabs.map((tab) => {
                const active = pathname === tab.href;
                return (
                  <li key={tab.href}>
                    <Link
                      href={tab.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
                        'focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none',
                        active ? 'border-brand text-ink' : 'border-transparent text-ink-muted',
                      )}
                    >
                      {tab.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <LanguageSwitcher />
        </div>
      </header>
      <main className="flex-1 px-4 py-5">{children}</main>
      {bottomBar ? (
        <div className="sticky bottom-0 border-t border-line bg-surface-raised/95 px-4 py-3 backdrop-blur">
          {bottomBar}
        </div>
      ) : null}
      <AssistanceSheet open={assistanceOpen} onClose={() => setAssistanceOpen(false)} />
    </div>
  );
}
