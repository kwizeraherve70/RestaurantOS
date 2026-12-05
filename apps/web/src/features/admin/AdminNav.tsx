'use client';

import { useTranslations } from 'next-intl';

import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

const LINKS = [
  { href: '/admin', key: 'overview' },
  { href: '/admin/orders', key: 'orders' },
  { href: '/admin/menu', key: 'menu' },
  { href: '/admin/tables', key: 'tables' },
  { href: '/admin/staff', key: 'staff' },
  { href: '/admin/payments', key: 'payments' },
  { href: '/admin/ai', key: 'ai' },
  { href: '/admin/ai/conversations', key: 'aiConversations' },
  { href: '/admin/settings', key: 'settings' },
] as const;

/** Admin section navigation (sidebar on large screens, a row of links below). */
export function AdminNav() {
  const t = useTranslations('admin.nav');
  const pathname = usePathname();
  return (
    <nav aria-label={t('label')} className="lg:w-48 lg:shrink-0">
      <ul className="flex gap-1 overflow-x-auto lg:flex-col">
        {LINKS.map((link) => {
          // Conversation detail pages keep the review link active.
          const active =
            pathname === link.href ||
            (link.href === '/admin/ai/conversations' && pathname.startsWith(`${link.href}/`));
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap',
                  'focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none',
                  active ? 'bg-ink text-surface' : 'text-ink-muted hover:bg-line/50 hover:text-ink',
                )}
              >
                {t(link.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
