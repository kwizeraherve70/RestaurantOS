'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { Link } from '@/i18n/navigation';
import { api, queryKeys } from '@/lib/api-client';

/** Landing page for managers: live counts and the screens they can open. */
export function AdminOverview() {
  const t = useTranslations('admin.overview');
  const orders = useQuery({ queryKey: queryKeys.orders, queryFn: () => api.orders.list() });
  const tables = useQuery({ queryKey: queryKeys.tables, queryFn: api.tables.list });
  const requests = useQuery({ queryKey: queryKeys.requests, queryFn: api.service.list });

  const stats = [
    { key: 'openOrders', value: orders.data?.orders.length },
    { key: 'seatedTables', value: tables.data?.tables.filter((table) => table.openSession).length },
    { key: 'openRequests', value: requests.data?.requests.length },
  ] as const;
  const links = [
    { href: '/admin/orders', key: 'orders' },
    { href: '/admin/menu', key: 'menu' },
    { href: '/admin/tables', key: 'tables' },
    { href: '/admin/staff', key: 'staff' },
    { href: '/admin/payments', key: 'payments' },
    { href: '/admin/ai', key: 'ai' },
    { href: '/admin/settings', key: 'settings' },
    { href: '/kitchen', key: 'kitchen' },
    { href: '/waiter', key: 'waiter' },
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>
      <dl className="grid gap-3 sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.key} className="rounded-2xl border border-line bg-surface-raised p-4">
            <dt className="text-sm text-ink-muted">{t(`stats.${stat.key}`)}</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums">{stat.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <ul className="grid gap-3 sm:grid-cols-2">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="flex flex-col gap-1 rounded-2xl border border-line bg-surface-raised p-4 hover:border-ink-muted focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <span className="font-semibold">{t(`links.${link.key}.title`)}</span>
              <span className="text-sm text-ink-muted">{t(`links.${link.key}.body`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
