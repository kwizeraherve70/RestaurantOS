'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';

import { LogoutButton } from './LogoutButton';
import { useCurrentUser } from './useCurrentUser';

export interface StaffShellProps {
  title: string;
  children: ReactNode;
}

export function StaffShell({ title, children }: StaffShellProps) {
  const t = useTranslations('common.auth');
  const { data } = useCurrentUser();

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface-raised">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-8">
          <h1 className="font-display text-2xl font-semibold">{title}</h1>
          <div className="flex flex-wrap items-center gap-3">
            {data ? (
              <p className="text-sm text-ink-muted">
                {t('signedInAs', { name: data.user.name })} · {t(`roles.${data.user.role}`)}
              </p>
            ) : null}
            <LanguageSwitcher />
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 lg:px-8">{children}</main>
    </div>
  );
}
