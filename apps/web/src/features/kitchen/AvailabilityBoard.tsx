'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';

import { REALTIME_EVENTS } from '@resto/shared';

import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { api, queryKeys } from '@/lib/api-client';
import { localize } from '@/lib/localize';

/** Sold-out switches for items and options; guests see changes at once. */
export function AvailabilityBoard() {
  const t = useTranslations('kitchen.availability');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const menu = useQuery({ queryKey: queryKeys.menuManage, queryFn: api.menu.manage });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.menuManage });
  useRealtimeEvent(REALTIME_EVENTS.menuAvailabilityChanged, refresh);

  const setItem = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) =>
      api.menu.setItemAvailability(id, available),
    onSettled: refresh,
  });
  const setModifier = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) =>
      api.menu.setModifierAvailability(id, available),
    onSettled: refresh,
  });

  if (menu.isPending) {
    return (
      <p role="status" className="text-xl">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (menu.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-xl">{tCommon('errors.generic')}</p>
        <Button onClick={() => void menu.refetch()}>{tCommon('actions.retry')}</Button>
      </div>
    );
  }

  const failed = setItem.isError || setModifier.isError;

  return (
    <div className="flex flex-col gap-6">
      <p className="text-lg opacity-80">{t('help')}</p>
      {failed ? (
        <p
          role="alert"
          className="rounded-lg border border-danger bg-surface-raised px-4 py-3 text-danger"
        >
          {tCommon('errors.generic')}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {menu.data.categories.map((category) => (
          <section key={category.id} className="rounded-2xl bg-surface-raised p-4 text-ink">
            <h2 className="mb-2 text-xl font-semibold">{localize(category.name, locale)}</h2>
            {category.items.length === 0 ? (
              <p className="text-ink-muted">{t('noItems')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {category.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-1">
                    <span
                      className={item.available ? 'text-lg' : 'text-lg text-ink-muted line-through'}
                    >
                      {localize(item.name, locale)}
                    </span>
                    <Switch
                      checked={item.available}
                      label={item.available ? t('available') : t('soldOut')}
                      disabled={setItem.isPending}
                      onChange={(available) => setItem.mutate({ id: item.id, available })}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {menu.data.modifierGroups.length > 0 ? (
          <section className="rounded-2xl bg-surface-raised p-4 text-ink">
            <h2 className="mb-2 text-xl font-semibold">{t('options')}</h2>
            {menu.data.modifierGroups.map((group) => (
              <div key={group.id} className="mb-3">
                <h3 className="font-semibold text-ink-muted">{localize(group.name, locale)}</h3>
                <ul className="divide-y divide-line">
                  {group.modifiers.map((modifier) => (
                    <li key={modifier.id} className="flex items-center justify-between gap-3 py-1">
                      <span className={modifier.available ? '' : 'text-ink-muted line-through'}>
                        {localize(modifier.name, locale)}
                      </span>
                      <Switch
                        checked={modifier.available}
                        label={modifier.available ? t('available') : t('soldOut')}
                        disabled={setModifier.isPending}
                        onChange={(available) => setModifier.mutate({ id: modifier.id, available })}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
