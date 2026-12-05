'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/Button';
import { api, queryKeys } from '@/lib/api-client';

import { SettingsForm } from './SettingsForm';

/** Tax, service charge and opening hours (editable), plus the provider-managed setup. */
export function AdminSettings() {
  const tCommon = useTranslations('common');
  const settings = useQuery({
    queryKey: queryKeys.restaurantSettings,
    queryFn: api.restaurant.settings,
  });

  if (settings.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (settings.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{tCommon('errors.generic')}</p>
        <Button variant="secondary" onClick={() => void settings.refetch()}>
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }
  // Keyed on the saved values so the form resets to them after a save or refetch.
  return <SettingsForm key={JSON.stringify(settings.data)} settings={settings.data} />;
}
