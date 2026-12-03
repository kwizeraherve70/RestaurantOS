'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import type { Role } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiError } from '@/lib/api-client';

import { ROLE_HOME } from './role-home';
import { useCurrentUser } from './useCurrentUser';

export interface RequireRoleProps {
  roles: Role[];
  children: ReactNode;
}

/**
 * UI-side gate for staff screens. It only decides what to render — the API enforces access on
 * every request with requireAuth + requireRole.
 */
export function RequireRole({ roles, children }: RequireRoleProps) {
  const t = useTranslations('common');
  const router = useRouter();
  const { data, error, isPending, refetch } = useCurrentUser();
  const unauthenticated = error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (unauthenticated) router.replace('/login');
  }, [unauthenticated, router]);

  if (isPending || unauthenticated) {
    return (
      <p role="status" className="p-8 text-ink-muted">
        {t('states.loading')}
      </p>
    );
  }

  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 p-8">
        <p className="text-ink">{t('errors.generic')}</p>
        <Button variant="secondary" onClick={() => void refetch()}>
          {t('actions.retry')}
        </Button>
      </div>
    );
  }

  if (!roles.includes(data.user.role)) {
    return (
      <main className="mx-auto flex max-w-md flex-col gap-3 px-4 py-16">
        <h1 className="font-display text-2xl font-semibold">{t('auth.guard.forbiddenTitle')}</h1>
        <p className="text-ink-muted">{t('auth.guard.forbiddenBody')}</p>
        <Link
          href={ROLE_HOME[data.user.role]}
          className="text-brand underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          {t('auth.guard.goHome')}
        </Link>
      </main>
    );
  }

  return children;
}
