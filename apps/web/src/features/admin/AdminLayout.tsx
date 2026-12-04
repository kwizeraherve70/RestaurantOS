'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { RequireRole } from '@/features/auth/RequireRole';
import { StaffShell } from '@/features/auth/StaffShell';

import { AdminNav } from './AdminNav';

export interface AdminLayoutProps {
  children: ReactNode;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  const t = useTranslations('admin');
  return (
    <RequireRole roles={['manager', 'owner']}>
      <StaffShell title={t('title')}>
        <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
          <AdminNav />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </StaffShell>
    </RequireRole>
  );
}
