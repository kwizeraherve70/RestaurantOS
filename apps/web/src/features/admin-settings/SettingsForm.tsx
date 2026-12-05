'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { FormEvent } from 'react';

import { MAX_RATE_BPS, updateRestaurantSettingsInputSchema, WEEKDAYS } from '@resto/shared';
import type { OpeningHours, RestaurantSettings, Weekday } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { api, queryKeys } from '@/lib/api-client';

import { emptyHours, OpeningHoursEditor } from './OpeningHoursEditor';
import { bpsToPercent, percentToBps } from './rates';

export interface SettingsFormProps {
  settings: RestaurantSettings;
}

/** Editable settings form plus the read-only, provider-managed setup. */
export function SettingsForm({ settings }: SettingsFormProps) {
  const t = useTranslations('admin.settings');
  const tForm = useTranslations('admin.form');
  const tActions = useTranslations('common.actions');
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [tax, setTax] = useState(bpsToPercent(settings.pricing.taxRateBps));
  const [service, setService] = useState(bpsToPercent(settings.pricing.serviceChargeBps));
  const [includesTax, setIncludesTax] = useState(settings.pricing.pricesIncludeTax);
  const [hoursSet, setHoursSet] = useState(settings.openingHours !== null);
  const [hours, setHours] = useState<OpeningHours>(settings.openingHours ?? emptyHours());
  const [invalid, setInvalid] = useState<{ tax: boolean; service: boolean; days: Set<Weekday> }>({
    tax: false,
    service: false,
    days: new Set(),
  });
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: api.restaurant.updateSettings,
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.restaurantSettings, updated);
      // Guests' carts read pricing from the public restaurant info.
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurant, exact: true });
      setSaved(true);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    const taxRateBps = percentToBps(tax);
    const serviceChargeBps = percentToBps(service);
    const days = new Set(
      hoursSet
        ? WEEKDAYS.filter((day) => hours[day].some((interval) => interval.open === interval.close))
        : [],
    );
    const next = {
      tax: !(taxRateBps <= MAX_RATE_BPS),
      service: !(serviceChargeBps <= MAX_RATE_BPS),
      days,
    };
    setInvalid(next);
    if (next.tax || next.service || days.size > 0) return;

    const parsed = updateRestaurantSettingsInputSchema.safeParse({
      taxRateBps,
      serviceChargeBps,
      pricesIncludeTax: includesTax,
      openingHours: hoursSet ? hours : null,
    });
    if (!parsed.success) return;
    save.mutate(parsed.data);
  }

  const { config } = settings;
  const rateError = t('pricing.rateInvalid', { max: MAX_RATE_BPS / 100 });
  const mode = (value: RestaurantSettings['config']['paymentMode']) => t(`setup.modes.${value}`);
  const setupRows = [
    { label: t('setup.name'), value: config.name },
    { label: t('setup.currency'), value: config.currency },
    { label: t('setup.timezone'), value: config.timezone },
    {
      label: t('setup.languages'),
      value: config.locales.enabled.map((locale) => tForm(`language.${locale}`)).join(', '),
    },
    {
      label: t('setup.paymentMode'),
      value:
        config.paymentMode === config.effectivePaymentMode
          ? mode(config.paymentMode)
          : t('setup.modeFallback', {
              configured: mode(config.paymentMode),
              effective: mode(config.effectivePaymentMode),
            }),
    },
    {
      label: t('setup.onlinePayments'),
      value: config.onlinePaymentsReady
        ? t('setup.on')
        : config.features.onlinePayments
          ? t('setup.notConfigured')
          : t('setup.off'),
    },
    {
      label: t('setup.aiAssistant'),
      value: config.features.aiAssistant ? t('setup.on') : t('setup.off'),
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>

      <form noValidate onSubmit={submit} className="flex flex-col gap-8">
        <section aria-labelledby="settings-pricing" className="flex flex-col gap-4">
          <div>
            <h3 id="settings-pricing" className="text-lg font-semibold">
              {t('pricing.title')}
            </h3>
            <p className="text-sm text-ink-muted">{t('pricing.body')}</p>
          </div>
          <div className="grid gap-4 sm:max-w-md sm:grid-cols-2">
            <Input
              label={t('pricing.tax')}
              inputMode="decimal"
              value={tax}
              onChange={(event) => setTax(event.target.value)}
              error={invalid.tax ? rateError : undefined}
            />
            <Input
              label={t('pricing.serviceCharge')}
              inputMode="decimal"
              value={service}
              onChange={(event) => setService(event.target.value)}
              error={invalid.service ? rateError : undefined}
            />
          </div>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              checked={includesTax}
              onChange={(event) => setIncludesTax(event.target.checked)}
              className="size-5 accent-brand"
            />
            {t('pricing.includesTax')}
          </label>
        </section>

        <section aria-labelledby="settings-hours" className="flex flex-col gap-4">
          <div>
            <h3 id="settings-hours" className="text-lg font-semibold">
              {t('hours.title')}
            </h3>
            <p className="text-sm text-ink-muted">
              {t('hours.body', { timezone: config.timezone })}
            </p>
          </div>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              checked={hoursSet}
              onChange={(event) => setHoursSet(event.target.checked)}
              className="size-5 accent-brand"
            />
            {t('hours.enable')}
          </label>
          {hoursSet ? (
            <OpeningHoursEditor hours={hours} onChange={setHours} invalidDays={invalid.days} />
          ) : null}
        </section>

        {save.error ? (
          <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
            {errorMessage(save.error)}
          </p>
        ) : null}
        {saved ? (
          <p
            role="status"
            className="rounded-lg border border-line bg-surface-raised px-3 py-2 text-sm"
          >
            {t('saved')}
          </p>
        ) : null}
        <div>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? tActions('saving') : tActions('save')}
          </Button>
        </div>
      </form>

      <section aria-labelledby="settings-setup" className="flex flex-col gap-4">
        <div>
          <h3 id="settings-setup" className="text-lg font-semibold">
            {t('setup.title')}
          </h3>
          <p className="text-sm text-ink-muted">{t('setup.body')}</p>
        </div>
        <dl className="grid gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface-raised p-4 text-sm sm:grid-cols-2">
          {setupRows.map((row) => (
            <div key={row.label} className="flex flex-col gap-0.5">
              <dt className="text-ink-muted">{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
          <div className="flex flex-col gap-0.5">
            <dt className="text-ink-muted">{t('setup.brandColor')}</dt>
            <dd className="flex items-center gap-2">
              <span aria-hidden="true" className="size-4 rounded-full bg-brand" />
              <span className="font-mono">{config.brandColor}</span>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
