'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { ManagedTable } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api, queryKeys } from '@/lib/api-client';

import { QrDialog } from './QrDialog';
import { TableDialog } from './TableDialog';

export function AdminTables() {
  const t = useTranslations('admin.tables');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const tables = useQuery({ queryKey: queryKeys.tablesManage, queryFn: api.tables.manage });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['tables'] });
  const [editTarget, setEditTarget] = useState<{ table?: ManagedTable } | null>(null);
  const [qrTable, setQrTable] = useState<ManagedTable | null>(null);

  const rotate = useMutation({
    mutationFn: (table: ManagedTable) => api.tables.rotateQr(table.id),
    onSuccess: (updated) => setQrTable(updated),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (table: ManagedTable) => api.tables.remove(table.id),
    onSettled: refresh,
  });

  if (tables.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (tables.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{tCommon('errors.generic')}</p>
        <Button variant="secondary" onClick={() => void tables.refetch()}>
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }

  const actionError = errorMessage(rotate.error) ?? errorMessage(remove.error);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>
        <Button onClick={() => setEditTarget({})}>{t('add')}</Button>
      </div>
      {actionError ? (
        <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
          {actionError}
        </p>
      ) : null}
      {tables.data.tables.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface-raised">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-ink-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('label')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('zone')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('seats')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('waiter')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('status')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">{t('actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tables.data.tables.map((table) => (
                <tr key={table.id}>
                  <th scope="row" className="px-4 py-2 text-base font-semibold">
                    {table.label}
                  </th>
                  <td className="px-4 py-2">{table.zone ?? '—'}</td>
                  <td className="px-4 py-2 tabular-nums">{table.seats ?? '—'}</td>
                  <td className="px-4 py-2">{table.assignedWaiter?.name ?? t('noWaiter')}</td>
                  <td className="px-4 py-2">
                    <span className="flex flex-wrap gap-1">
                      {table.active ? null : <Badge tone="danger">{t('inactive')}</Badge>}
                      {table.openSession ? <Badge tone="brand">{t('seated')}</Badge> : null}
                      {table.active && !table.openSession ? <Badge>{t('free')}</Badge> : null}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setQrTable(table)}>
                        {t('qr')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditTarget({ table })}>
                        {tCommon('actions.edit')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={rotate.isPending}
                        onClick={() => {
                          if (window.confirm(t('rotateConfirm', { label: table.label })))
                            rotate.mutate(table);
                        }}
                      >
                        {t('rotate')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (window.confirm(t('deleteConfirm', { label: table.label })))
                            remove.mutate(table);
                        }}
                      >
                        {tCommon('actions.delete')}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TableDialog
        key={`table-${editTarget ? (editTarget.table?.id ?? 'new') : 'closed'}`}
        target={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={refresh}
      />
      <QrDialog table={qrTable} onClose={() => setQrTable(null)} />
    </div>
  );
}
