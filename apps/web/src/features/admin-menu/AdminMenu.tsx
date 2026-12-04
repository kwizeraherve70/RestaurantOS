'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { REALTIME_EVENTS } from '@resto/shared';
import type { Category, MenuItem, Modifier, ModifierGroup } from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api, queryKeys } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { localize } from '@/lib/localize';

import { CategoryDialog } from './CategoryDialog';
import { ItemDialog } from './ItemDialog';
import { ModifierDialog } from './ModifierDialog';
import { ModifierGroupDialog } from './ModifierGroupDialog';

type Removal =
  | { kind: 'category'; id: string }
  | { kind: 'item'; id: string }
  | { kind: 'group'; id: string }
  | { kind: 'modifier'; id: string };

/** Menu management: categories with their items, then reusable option groups. */
export function AdminMenu() {
  const t = useTranslations('admin.menu');
  const tForm = useTranslations('admin.form');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const menu = useQuery({ queryKey: queryKeys.menuManage, queryFn: api.menu.manage });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['menu'] });
  };
  useRealtimeEvent(REALTIME_EVENTS.menuAvailabilityChanged, refresh);

  const [categoryTarget, setCategoryTarget] = useState<{ category?: Category } | null>(null);
  const [itemTarget, setItemTarget] = useState<{ categoryId?: string; item?: MenuItem } | null>(
    null,
  );
  const [groupTarget, setGroupTarget] = useState<{ group?: ModifierGroup } | null>(null);
  const [modifierTarget, setModifierTarget] = useState<{
    groupId: string;
    modifier?: Modifier;
  } | null>(null);

  const remove = useMutation({
    mutationFn: (removal: Removal) => {
      switch (removal.kind) {
        case 'category':
          return api.menu.deleteCategory(removal.id);
        case 'item':
          return api.menu.deleteItem(removal.id);
        case 'group':
          return api.menu.deleteModifierGroup(removal.id);
        case 'modifier':
          return api.menu.deleteModifier(removal.id);
      }
    },
    onSettled: refresh,
  });
  const availability = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) =>
      api.menu.setItemAvailability(id, available),
    onSettled: refresh,
  });

  function confirmRemove(removal: Removal, name: string) {
    if (window.confirm(t('deleteConfirm', { name }))) remove.mutate(removal);
  }

  if (menu.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (menu.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{tCommon('errors.generic')}</p>
        <Button variant="secondary" onClick={() => void menu.refetch()}>
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }

  const { categories, modifierGroups, currency } = menu.data;
  const actionError = errorMessage(remove.error) ?? errorMessage(availability.error);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setCategoryTarget({})}>
            {t('addCategory')}
          </Button>
          <Button onClick={() => setItemTarget({})} disabled={categories.length === 0}>
            {t('addItem')}
          </Button>
        </div>
      </div>

      {actionError ? (
        <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
          {actionError}
        </p>
      ) : null}

      {categories.length === 0 ? <EmptyState title={t('noCategories')} /> : null}

      {categories.map((category) => {
        const categoryName = localize(category.name, locale);
        return (
          <section
            key={category.id}
            aria-labelledby={`cat-${category.id}`}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <h3
                id={`cat-${category.id}`}
                className="flex items-center gap-2 text-lg font-semibold"
              >
                {categoryName}
                {category.visible ? null : <Badge>{t('hidden')}</Badge>}
              </h3>
              <div className="flex flex-wrap gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setItemTarget({ categoryId: category.id })}
                >
                  {t('addItemHere')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setCategoryTarget({ category })}>
                  {tCommon('actions.edit')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger"
                  onClick={() => confirmRemove({ kind: 'category', id: category.id }, categoryName)}
                >
                  {tCommon('actions.delete')}
                </Button>
              </div>
            </div>
            {category.items.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('noItems')}</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line bg-surface-raised">
                {category.items.map((item) => {
                  const itemName = localize(item.name, locale);
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm"
                    >
                      <div className="min-w-40 flex-1">
                        <p className="font-medium">{itemName}</p>
                        <p className="flex flex-wrap gap-1 text-ink-muted">
                          {item.visible ? null : <Badge>{t('hidden')}</Badge>}
                          {item.prepStation ? <Badge>{item.prepStation}</Badge> : null}
                          {item.modifierGroupIds.length > 0 ? (
                            <Badge>
                              {t('optionGroupCount', { count: item.modifierGroupIds.length })}
                            </Badge>
                          ) : null}
                        </p>
                      </div>
                      <span className="w-28 text-right font-medium tabular-nums">
                        {formatMoney(item.price, currency, locale)}
                      </span>
                      <Switch
                        checked={item.available}
                        label={item.available ? tForm('available') : t('soldOut')}
                        disabled={availability.isPending}
                        onChange={(available) => availability.mutate({ id: item.id, available })}
                      />
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => setItemTarget({ item })}>
                          {tCommon('actions.edit')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger"
                          onClick={() => confirmRemove({ kind: 'item', id: item.id }, itemName)}
                        >
                          {tCommon('actions.delete')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}

      <section aria-labelledby="option-groups" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
          <h2 id="option-groups" className="font-display text-xl font-semibold">
            {t('optionGroups')}
          </h2>
          <Button variant="secondary" size="sm" onClick={() => setGroupTarget({})}>
            {t('addGroup')}
          </Button>
        </div>
        <p className="text-sm text-ink-muted">{t('optionGroupsHelp')}</p>
        {modifierGroups.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('noGroups')}</p>
        ) : null}
        <div className="grid gap-3 md:grid-cols-2">
          {modifierGroups.map((group) => {
            const groupName = localize(group.name, locale);
            return (
              <article
                key={group.id}
                className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-raised p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{groupName}</h3>
                    <p className="text-sm text-ink-muted">
                      {t('bounds', { min: group.minSelect, max: group.maxSelect })}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setGroupTarget({ group })}>
                      {tCommon('actions.edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-danger"
                      onClick={() => confirmRemove({ kind: 'group', id: group.id }, groupName)}
                    >
                      {tCommon('actions.delete')}
                    </Button>
                  </div>
                </div>
                <ul className="divide-y divide-line text-sm">
                  {group.modifiers.map((modifier) => {
                    const modifierName = localize(modifier.name, locale);
                    return (
                      <li key={modifier.id} className="flex items-center gap-2 py-1">
                        <span className="flex-1">
                          {modifierName}
                          {modifier.available ? null : (
                            <Badge tone="danger" className="ml-2">
                              {t('soldOut')}
                            </Badge>
                          )}
                        </span>
                        <span className="tabular-nums text-ink-muted">
                          {modifier.priceDelta === 0
                            ? ''
                            : `${modifier.priceDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(modifier.priceDelta), currency, locale)}`}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setModifierTarget({ groupId: group.id, modifier })}
                        >
                          {tCommon('actions.edit')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger"
                          onClick={() =>
                            confirmRemove({ kind: 'modifier', id: modifier.id }, modifierName)
                          }
                        >
                          {tCommon('actions.delete')}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                <Button
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={() => setModifierTarget({ groupId: group.id })}
                >
                  {t('addOption')}
                </Button>
              </article>
            );
          })}
        </div>
      </section>

      <CategoryDialog
        key={`category-${categoryTarget ? (categoryTarget.category?.id ?? 'new') : 'closed'}`}
        target={categoryTarget}
        onClose={() => setCategoryTarget(null)}
        onSaved={refresh}
      />
      <ItemDialog
        key={`item-${itemTarget ? (itemTarget.item?.id ?? `new-${itemTarget.categoryId ?? ''}`) : 'closed'}`}
        target={itemTarget}
        categories={categories}
        groups={modifierGroups}
        currency={currency}
        onClose={() => setItemTarget(null)}
        onSaved={refresh}
      />
      <ModifierGroupDialog
        key={`group-${groupTarget ? (groupTarget.group?.id ?? 'new') : 'closed'}`}
        target={groupTarget}
        onClose={() => setGroupTarget(null)}
        onSaved={refresh}
      />
      <ModifierDialog
        key={`modifier-${modifierTarget ? (modifierTarget.modifier?.id ?? `new-${modifierTarget.groupId}`) : 'closed'}`}
        target={modifierTarget}
        currency={currency}
        onClose={() => setModifierTarget(null)}
        onSaved={refresh}
      />
    </div>
  );
}
