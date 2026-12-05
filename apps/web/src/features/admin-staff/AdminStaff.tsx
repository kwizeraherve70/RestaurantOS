'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { manageableRoles } from '@resto/shared';
import type { Locale, ManagedStaff } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { useCurrentUser } from '@/features/auth/useCurrentUser';
import { useRestaurant } from '@/features/guest/useRestaurant';
import { api, queryKeys } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';

import { PasswordDialog } from './PasswordDialog';
import { StaffDialog } from './StaffDialog';

/** Staff accounts: add people, change roles, deactivate, reset passwords. */
export function AdminStaff() {
  const t = useTranslations('admin.staff');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const me = useCurrentUser();
  const restaurant = useRestaurant();
  const staff = useQuery({ queryKey: queryKeys.staffManage, queryFn: api.staff.manage });
  const [editTarget, setEditTarget] = useState<{ member?: ManagedStaff } | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<ManagedStaff | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['staff'] });
    // Deactivating a waiter unassigns their tables.
    void queryClient.invalidateQueries({ queryKey: ['tables'] });
  };
  const setActive = useMutation({
    mutationFn: ({ member, active }: { member: ManagedStaff; active: boolean }) =>
      api.staff.update(member.id, { active }),
    onSuccess: (member) =>
      setNotice(t(member.active ? 'reactivated' : 'deactivated', { name: member.name })),
    onSettled: refresh,
  });

  if (staff.isPending || me.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (staff.error || !me.data) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{tCommon('errors.generic')}</p>
        <Button variant="secondary" onClick={() => void staff.refetch()}>
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }

  const actor = me.data.user;
  const canManage = (member: ManagedStaff) =>
    member.id === actor.id || manageableRoles(actor.role).includes(member.role);
  const timeZone = restaurant.data?.timezone ?? 'UTC';
  const actionError = errorMessage(setActive.error);

  function toggleActive(member: ManagedStaff) {
    const confirmKey = member.active
      ? member.assignedTables > 0
        ? 'deactivateConfirmTables'
        : 'deactivateConfirm'
      : 'reactivateConfirm';
    if (window.confirm(t(confirmKey, { name: member.name, count: member.assignedTables }))) {
      setNotice(null);
      setActive.mutate({ member, active: !member.active });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>
        <Button onClick={() => setEditTarget({})}>{t('add')}</Button>
      </div>
      {actor.role === 'manager' ? (
        <p className="text-sm text-ink-muted">{t('managerLimits')}</p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-line bg-surface-raised px-3 py-2 text-sm"
        >
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
          {actionError}
        </p>
      ) : null}
      {staff.data.staff.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <div className="relative overflow-x-auto rounded-2xl border border-line bg-surface-raised">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-ink-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('name')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('role')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  {t('status')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium whitespace-nowrap">
                  {t('lastLogin')}
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">{t('actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {staff.data.staff.map((member) => {
                const self = member.id === actor.id;
                return (
                  <tr key={member.id} className={member.active ? undefined : 'text-ink-muted'}>
                    <th scope="row" className="min-w-56 px-4 py-2 font-normal">
                      <span className="block text-base font-semibold">
                        {member.name}
                        {self ? (
                          <span className="ml-2 text-sm font-normal text-ink-muted">
                            {t('you')}
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-ink-muted wrap-anywhere">{member.email}</span>
                      {member.phone ? (
                        <span className="block text-ink-muted">{member.phone}</span>
                      ) : null}
                    </th>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {tCommon(`auth.roles.${member.role}`)}
                      {member.role === 'waiter' && member.assignedTables > 0 ? (
                        <span className="block text-ink-muted">
                          {t('tables', { count: member.assignedTables })}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2">
                      {member.active ? (
                        <Badge tone="ready">{t('active')}</Badge>
                      ) : (
                        <Badge tone="danger">{t('inactive')}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {member.lastLoginAt
                        ? formatDateTime(new Date(member.lastLoginAt), locale, timeZone)
                        : t('never')}
                    </td>
                    <td className="px-4 py-2">
                      {canManage(member) ? (
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditTarget({ member })}
                          >
                            {tCommon('actions.edit')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setNotice(null);
                              setPasswordTarget(member);
                            }}
                          >
                            {t('resetPassword')}
                          </Button>
                          {self ? null : (
                            <Button
                              variant="ghost"
                              size="sm"
                              className={member.active ? 'text-danger' : undefined}
                              disabled={setActive.isPending}
                              onClick={() => toggleActive(member)}
                            >
                              {member.active ? t('deactivate') : t('reactivate')}
                            </Button>
                          )}
                        </div>
                      ) : (
                        <p className="text-right text-ink-muted">{t('ownerOnly')}</p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <StaffDialog
        key={`staff-${editTarget ? (editTarget.member?.id ?? 'new') : 'closed'}`}
        target={editTarget}
        actor={actor}
        onClose={() => setEditTarget(null)}
        onSaved={refresh}
      />
      <PasswordDialog
        key={`password-${passwordTarget?.id ?? 'closed'}`}
        member={passwordTarget}
        self={passwordTarget?.id === actor.id}
        onClose={() => setPasswordTarget(null)}
        onDone={(member) => setNotice(t('passwordReset', { name: member.name }))}
      />
    </div>
  );
}
