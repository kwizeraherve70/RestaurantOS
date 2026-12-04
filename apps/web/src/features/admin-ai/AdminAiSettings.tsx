'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { FormEvent } from 'react';

import {
  AI_MAX_MESSAGES_PER_SESSION_LIMIT,
  LOCALES,
  updateAiConfigInputSchema,
} from '@resto/shared';
import type { AiConfig, AiConfigResponse, Locale, MenuResponse } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { Link } from '@/i18n/navigation';
import { api, queryKeys } from '@/lib/api-client';
import { localize } from '@/lib/localize';

const MAX_FEATURED = 20;

/** AI assistant settings: on/off, persona, languages, suggestions, limits. */
export function AdminAiSettings() {
  const tCommon = useTranslations('common');
  const config = useQuery({ queryKey: queryKeys.aiConfig, queryFn: api.ai.getConfig });
  const menu = useQuery({ queryKey: queryKeys.menuManage, queryFn: api.menu.manage });

  if (config.isPending || menu.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }
  if (config.error || menu.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{tCommon('errors.generic')}</p>
        <Button
          variant="secondary"
          onClick={() => {
            void config.refetch();
            void menu.refetch();
          }}
        >
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }
  // The form copies the config once; background refetches do not overwrite unsaved edits.
  return <AiSettingsForm data={config.data} menu={menu.data} />;
}

interface AiSettingsFormProps {
  data: AiConfigResponse;
  menu: MenuResponse;
}

function AiSettingsForm({ data, menu }: AiSettingsFormProps) {
  const t = useTranslations('admin.ai');
  const tForm = useTranslations('admin.form');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const initial: AiConfig = data.config;

  const [enabled, setEnabled] = useState(initial.enabled);
  const [persona, setPersona] = useState(initial.persona ?? '');
  const [tone, setTone] = useState(initial.tone ?? '');
  const [languages, setLanguages] = useState<Locale[]>(initial.languages);
  const [upsellRules, setUpsellRules] = useState(initial.upsellRules ?? '');
  const [featured, setFeatured] = useState<string[]>(initial.featuredItemIds);
  const [forbidden, setForbidden] = useState(initial.forbiddenTopics.join('\n'));
  const [maxMessages, setMaxMessages] = useState(String(initial.maxMessagesPerSession));
  const [invalid, setInvalid] = useState(false);

  const save = useMutation({
    mutationFn: api.ai.updateConfig,
    onSuccess: (updated) => queryClient.setQueryData(queryKeys.aiConfig, updated),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateAiConfigInputSchema.safeParse({
      enabled,
      persona,
      tone,
      // Keep the order the restaurant uses: the first enabled language is the fallback.
      languages: LOCALES.filter((value) => languages.includes(value)),
      upsellRules,
      featuredItemIds: featured,
      forbiddenTopics: forbidden
        .split('\n')
        .map((topic) => topic.trim())
        .filter(Boolean),
      maxMessagesPerSession: Number(maxMessages),
    });
    setInvalid(!parsed.success);
    if (parsed.success) save.mutate(parsed.data);
  }

  const providerNames = data.providers.map((name) => t(`providers.${name}`));
  const saveError = errorMessage(save.error);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>
        <Link
          href="/admin/ai/conversations"
          className="text-sm font-medium text-brand underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
        >
          {t('reviewLink')}
        </Link>
      </div>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-raised p-5">
        <Switch checked={enabled} onChange={setEnabled} label={t('enabled')} />
        {data.providers.length === 0 ? (
          <p role="alert" className="rounded-lg border border-danger px-3 py-2 text-sm text-danger">
            {t('noProvider')}
          </p>
        ) : (
          <p className="text-sm text-ink-muted">
            {providerNames.length > 1
              ? t('providerWithBackup', { primary: providerNames[0]!, backup: providerNames[1]! })
              : t('providerSingle', { primary: providerNames[0]! })}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface-raised p-5">
        <h3 className="text-lg font-semibold">{t('personality')}</h3>
        <Input
          label={t('persona')}
          placeholder={t('personaPlaceholder')}
          maxLength={200}
          value={persona}
          onChange={(event) => setPersona(event.target.value)}
        />
        <Input
          label={t('tone')}
          placeholder={t('tonePlaceholder')}
          maxLength={200}
          value={tone}
          onChange={(event) => setTone(event.target.value)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">
            {t('languages')}
            <span aria-hidden="true" className="text-danger">
              {' *'}
            </span>
          </legend>
          <p className="text-sm text-ink-muted">{t('languagesHelp')}</p>
          <div className="flex flex-wrap gap-4">
            {LOCALES.map((value) => (
              <label key={value} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-brand"
                  checked={languages.includes(value)}
                  onChange={(event) =>
                    setLanguages((current) =>
                      event.target.checked
                        ? [...current, value]
                        : current.filter((entry) => entry !== value),
                    )
                  }
                />
                {tForm(`language.${value}`)}
              </label>
            ))}
          </div>
          {languages.length === 0 ? (
            <p className="text-sm text-danger">{t('languagesRequired')}</p>
          ) : null}
        </fieldset>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface-raised p-5">
        <h3 className="text-lg font-semibold">{t('suggestions')}</h3>
        <Textarea
          label={t('upsellRules')}
          placeholder={t('upsellPlaceholder')}
          maxLength={1000}
          rows={3}
          value={upsellRules}
          onChange={(event) => setUpsellRules(event.target.value)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t('featured')}</legend>
          <p className="text-sm text-ink-muted">
            {t('featuredHelp', { max: MAX_FEATURED, count: featured.length })}
          </p>
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {menu.categories.map((category) => (
              <div key={category.id} className="flex flex-col">
                <p className="mt-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  {localize(category.name, locale)}
                </p>
                {category.items.map((item) => {
                  const checked = featured.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className="inline-flex min-h-11 items-center gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="size-5 accent-brand"
                        checked={checked}
                        disabled={!checked && featured.length >= MAX_FEATURED}
                        onChange={(event) =>
                          setFeatured((current) =>
                            event.target.checked
                              ? [...current, item.id]
                              : current.filter((id) => id !== item.id),
                          )
                        }
                      />
                      <span>
                        {localize(item.name, locale)}
                        {item.visible ? null : (
                          <span className="text-ink-muted"> · {t('hiddenDish')}</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface-raised p-5">
        <h3 className="text-lg font-semibold">{t('limits')}</h3>
        <Textarea
          label={t('forbiddenTopics')}
          placeholder={t('forbiddenPlaceholder')}
          rows={3}
          value={forbidden}
          onChange={(event) => setForbidden(event.target.value)}
        />
        <Input
          label={t('maxMessages')}
          type="number"
          inputMode="numeric"
          min={1}
          max={AI_MAX_MESSAGES_PER_SESSION_LIMIT}
          required
          value={maxMessages}
          onChange={(event) => setMaxMessages(event.target.value)}
          error={
            invalid &&
            !(Number(maxMessages) >= 1 && Number(maxMessages) <= AI_MAX_MESSAGES_PER_SESSION_LIMIT)
              ? t('maxMessagesInvalid', { max: AI_MAX_MESSAGES_PER_SESSION_LIMIT })
              : undefined
          }
        />
      </section>

      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink-muted">{t('appliesToNew')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" disabled={save.isPending}>
            {t('save')}
          </Button>
          {save.isSuccess ? (
            <p role="status" className="text-sm text-status-ready">
              {t('saved')}
            </p>
          ) : null}
        </div>
        {invalid ? (
          <p role="alert" className="text-sm text-danger">
            {tForm('invalid')}
          </p>
        ) : null}
        {saveError ? (
          <p role="alert" className="text-sm text-danger">
            {saveError}
          </p>
        ) : null}
      </div>
    </form>
  );
}
