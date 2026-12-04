'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { ConnectionIndicator } from '@/components/common/ConnectionIndicator';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { RealtimeProvider } from '@/components/common/RealtimeProvider';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

import { LogoutButton } from './LogoutButton';
import { useCurrentUser } from './useCurrentUser';

export interface StaffShellProps {
  title: string;
  children: ReactNode;
  /** `kitchen`: dark, full-width content area for the wall screen. */
  variant?: 'default' | 'kitchen';
  /** Extra controls in the header (e.g. kitchen sound toggle). */
  actions?: ReactNode;
}

const SCREENS = [
  { href: '/admin', key: 'admin' },
  { href: '/kitchen', key: 'kitchen' },
  { href: '/waiter', key: 'waiter' },
] as const;

/**
 * Header + live-update connection for staff screens. Rendered inside RequireRole, so the user
 * is signed in; the socket authenticates with the same session cookie.
 */
export function StaffShell({ title, children, variant = 'default', actions }: StaffShellProps) {
  const t = useTranslations('common');
  const { data } = useCurrentUser();
  const pathname = usePathname();
  const kitchen = variant === 'kitchen';
  const canSwitch = data?.user.role === 'manager' || data?.user.role === 'owner';

  return (
    <RealtimeProvider connectKey={data ? data.user.id : null}>
      <div className={cn('flex min-h-dvh flex-col', kitchen && 'bg-kds-bg')}>
        <header className="border-b border-line bg-surface-raised">
          <div
            className={cn(
              'mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-8',
              kitchen ? 'max-w-none' : 'max-w-6xl',
            )}
          >
            <div className="flex flex-wrap items-center gap-4">
              <h1 className="font-display text-2xl font-semibold">{title}</h1>
              <ConnectionIndicator />
              {canSwitch ? (
                <nav aria-label={t('nav.screens')}>
                  <ul className="flex gap-1">
                    {SCREENS.map((screen) => {
                      const active = pathname.startsWith(screen.href);
                      return (
                        <li key={screen.href}>
                          <Link
                            href={screen.href}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'inline-flex min-h-11 items-center rounded-full px-3 text-sm',
                              'focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none',
                              active
                                ? 'font-semibold text-ink underline underline-offset-4'
                                : 'text-ink-muted hover:text-ink',
                            )}
                          >
                            {t(`nav.${screen.key}`)}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {actions}
              {data ? (
                <p className="text-sm text-ink-muted">
                  {t('auth.signedInAs', { name: data.user.name })} ·{' '}
                  {t(`auth.roles.${data.user.role}`)}
                </p>
              ) : null}
              <LanguageSwitcher />
              <LogoutButton />
            </div>
          </div>
        </header>
        <main
          className={cn(
            'mx-auto w-full flex-1 px-4 py-6 lg:px-8',
            kitchen ? 'max-w-none text-surface' : 'max-w-6xl',
          )}
        >
          {children}
        </main>
      </div>
    </RealtimeProvider>
  );
}
