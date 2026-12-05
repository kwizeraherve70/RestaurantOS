'use client';

import { useTranslations } from 'next-intl';

import { MAX_OPENING_INTERVALS, WEEKDAYS } from '@resto/shared';
import type { OpeningHours, OpeningInterval, Weekday } from '@resto/shared';

import { Button } from '@/components/ui/Button';

export const DEFAULT_INTERVAL: OpeningInterval = { open: '08:00', close: '22:00' };

export const emptyHours = (): OpeningHours =>
  Object.fromEntries(WEEKDAYS.map((day) => [day, []])) as unknown as OpeningHours;

export interface OpeningHoursEditorProps {
  hours: OpeningHours;
  onChange: (hours: OpeningHours) => void;
  /** Days with an invalid interval (same open and close time). */
  invalidDays: ReadonlySet<Weekday>;
}

/** Per weekday: closed, or up to three open–close intervals (close earlier = past midnight). */
export function OpeningHoursEditor({ hours, onChange, invalidDays }: OpeningHoursEditorProps) {
  const t = useTranslations('admin.settings.hours');

  const setDay = (day: Weekday, intervals: OpeningInterval[]) =>
    onChange({ ...hours, [day]: intervals });

  return (
    <ul className="divide-y divide-line rounded-2xl border border-line bg-surface-raised">
      {WEEKDAYS.map((day) => {
        const intervals = hours[day];
        const closed = intervals.length === 0;
        return (
          <li key={day} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
            <div className="flex items-center justify-between gap-3 sm:w-44 sm:shrink-0">
              <span className="font-semibold">{t(`days.${day}`)}</span>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!closed}
                  onChange={(event) => setDay(day, event.target.checked ? [DEFAULT_INTERVAL] : [])}
                  className="size-5 accent-brand"
                />
                {t('open')}
              </label>
            </div>
            {closed ? (
              <p className="flex min-h-11 items-center text-sm text-ink-muted">{t('closed')}</p>
            ) : (
              <div className="flex flex-1 flex-col gap-2">
                {intervals.map((interval, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor={`${day}-${index}-open`}>
                      {t('opensAt', { day: t(`days.${day}`) })}
                    </label>
                    <input
                      id={`${day}-${index}-open`}
                      type="time"
                      required
                      value={interval.open}
                      onChange={(event) =>
                        setDay(
                          day,
                          intervals.map((item, i) =>
                            i === index ? { ...item, open: event.target.value } : item,
                          ),
                        )
                      }
                      aria-invalid={invalidDays.has(day) || undefined}
                      className="min-h-11 rounded-lg border border-line bg-surface px-3 tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none aria-invalid:border-danger"
                    />
                    <span aria-hidden="true">–</span>
                    <label className="sr-only" htmlFor={`${day}-${index}-close`}>
                      {t('closesAt', { day: t(`days.${day}`) })}
                    </label>
                    <input
                      id={`${day}-${index}-close`}
                      type="time"
                      required
                      value={interval.close}
                      onChange={(event) =>
                        setDay(
                          day,
                          intervals.map((item, i) =>
                            i === index ? { ...item, close: event.target.value } : item,
                          ),
                        )
                      }
                      aria-invalid={invalidDays.has(day) || undefined}
                      className="min-h-11 rounded-lg border border-line bg-surface px-3 tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none aria-invalid:border-danger"
                    />
                    {interval.close < interval.open ? (
                      <span className="text-xs text-ink-muted">{t('nextDay')}</span>
                    ) : null}
                    {intervals.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setDay(
                            day,
                            intervals.filter((_, i) => i !== index),
                          )
                        }
                      >
                        {t('remove')}
                      </Button>
                    ) : null}
                  </div>
                ))}
                {invalidDays.has(day) ? (
                  <p className="text-sm text-danger">{t('invalid')}</p>
                ) : null}
                {intervals.length < MAX_OPENING_INTERVALS ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => setDay(day, [...intervals, { open: '18:00', close: '22:00' }])}
                  >
                    {t('addInterval')}
                  </Button>
                ) : null}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
