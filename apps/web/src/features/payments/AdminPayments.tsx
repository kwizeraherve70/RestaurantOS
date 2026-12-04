'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { PAYMENT_METHODS, PAYMENT_STATUSES, REALTIME_EVENTS } from '@resto/shared';
import type {
  Locale,
  Payment,
  PaymentMethod,
  PaymentStatus,
  ReconciliationIssue,
} from '@resto/shared';

import { EmptyState } from '@/components/common/EmptyState';
import { useRealtimeEvent } from '@/components/common/RealtimeProvider';
import { Badge } from '@/components/ui/Badge';
import type { BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { FormDialog } from '@/features/admin/FormDialog';
import { useApiErrorMessage } from '@/features/admin/useApiErrorMessage';
import { useRestaurant } from '@/features/guest/useRestaurant';
import { api, queryKeys } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';

const ISSUES_PREVIEW = 5;

const PERIOD_HOURS = { day: 24, week: 24 * 7, month: 24 * 30 } as const;
type Period = keyof typeof PERIOD_HOURS;

const STATUS_TONE: Record<PaymentStatus, BadgeTone> = {
  PENDING: 'preparing',
  SUCCEEDED: 'ready',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  REFUNDED: 'neutral',
};

const since = (period: Period) =>
  new Date(Date.now() - PERIOD_HOURS[period] * 3600 * 1000).toISOString();

type Action = { kind: 'refund' | 'void'; payment: Payment };

/** Every payment, what came in per method, and what needs a manager's attention. */
export function AdminPayments() {
  const t = useTranslations('admin.payments');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const restaurant = useRestaurant();
  const timeZone = restaurant.data?.timezone ?? 'UTC';
  const currency = restaurant.data?.currency ?? 'RWF';

  const [period, setPeriod] = useState<Period>('day');
  // Fixed when the period is picked, so the query key stays stable between renders.
  const [from, setFrom] = useState(() => since('day'));
  const [status, setStatus] = useState<PaymentStatus | ''>('');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [orderId, setOrderId] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  const filters = orderId
    ? { orderId, from: new Date(0).toISOString() }
    : { from, status: status || undefined, method: method || undefined };
  const list = useQuery({
    queryKey: queryKeys.paymentList(filters),
    queryFn: () => api.payments.list(filters),
  });
  const issues = useQuery({
    queryKey: queryKeys.reconciliation,
    queryFn: api.payments.reconciliation,
  });
  useRealtimeEvent(REALTIME_EVENTS.paymentUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.payments });
  });

  const sync = useMutation({
    mutationFn: api.payments.sync,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.payments }),
  });

  const money = (amount: number, code = currency) => formatMoney(amount, code, locale);
  const grandTotal = (list.data?.totals ?? []).reduce((sum, entry) => sum + entry.amount, 0);

  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-display text-2xl font-semibold">{t('title')}</h2>

      {restaurant.data && !restaurant.data.onlinePayments ? (
        <p className="rounded-lg border border-line bg-surface-raised px-4 py-3 text-sm text-ink-muted">
          {t('gatewayOff')}
        </p>
      ) : null}

      <IssuesSection
        issues={issues.data?.issues}
        loading={issues.isPending}
        failed={issues.isError}
        money={money}
        onShowOrder={setOrderId}
        onSync={(paymentId) => sync.mutate(paymentId)}
        syncing={sync.isPending ? sync.variables : null}
      />

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-lg font-semibold">{t('listTitle')}</h3>
          {orderId ? (
            <p className="flex items-center gap-2 text-sm">
              {t('filteredByOrder')}
              <Button variant="ghost" size="sm" onClick={() => setOrderId(null)}>
                {t('clearFilter')}
              </Button>
            </p>
          ) : (
            <div className="grid w-full grid-cols-1 gap-3 sm:w-auto sm:grid-cols-3">
              <Select
                label={t('period')}
                value={period}
                onChange={(event) => {
                  const next = event.target.value as Period;
                  setPeriod(next);
                  setFrom(since(next));
                }}
              >
                {(Object.keys(PERIOD_HOURS) as Period[]).map((value) => (
                  <option key={value} value={value}>
                    {t(`periods.${value}`)}
                  </option>
                ))}
              </Select>
              <Select
                label={t('status')}
                value={status}
                onChange={(event) => setStatus(event.target.value as PaymentStatus | '')}
              >
                <option value="">{t('all')}</option>
                {PAYMENT_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {t(`statuses.${value}`)}
                  </option>
                ))}
              </Select>
              <Select
                label={t('method')}
                value={method}
                onChange={(event) => setMethod(event.target.value as PaymentMethod | '')}
              >
                <option value="">{t('all')}</option>
                {PAYMENT_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {t(`methods.${value}`)}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        {list.isPending ? (
          <p role="status" className="text-ink-muted">
            {tCommon('states.loading')}
          </p>
        ) : list.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p>{tCommon('errors.generic')}</p>
            <Button variant="secondary" onClick={() => void list.refetch()}>
              {tCommon('actions.retry')}
            </Button>
          </div>
        ) : (
          <>
            {orderId ? null : (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="col-span-2 rounded-2xl border border-line bg-surface-raised p-4 sm:col-span-1">
                  <dt className="text-sm text-ink-muted">{t('totalsTitle')}</dt>
                  <dd className="text-2xl font-semibold tabular-nums">{money(grandTotal)}</dd>
                </div>
                {PAYMENT_METHODS.map((value) => {
                  const entry = list.data.totals.find((total) => total.method === value);
                  return (
                    <div
                      key={value}
                      className="rounded-2xl border border-line bg-surface-raised p-4"
                    >
                      <dt className="text-sm text-ink-muted">{t(`methods.${value}`)}</dt>
                      <dd className="text-xl font-semibold tabular-nums">
                        {money(entry?.amount ?? 0)}
                      </dd>
                      <dd className="text-xs text-ink-muted">
                        {t('count', { count: entry?.count ?? 0 })}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}

            {list.data.payments.length === 0 ? (
              <EmptyState title={t('empty')} />
            ) : (
              <div className="relative overflow-x-auto rounded-2xl border border-line bg-surface-raised">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line text-ink-muted">
                    <tr>
                      {(['time', 'order', 'method', 'amount', 'status', 'by'] as const).map(
                        (key) => (
                          <th key={key} scope="col" className="px-4 py-3 font-medium">
                            {t(`columns.${key}`)}
                          </th>
                        ),
                      )}
                      <th scope="col" className="px-4 py-3 font-medium">
                        <span className="sr-only">{t('columns.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {list.data.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                          {formatDateTime(
                            new Date(payment.paidAt ?? payment.createdAt),
                            locale,
                            timeZone,
                          )}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          {t('orderLabel', {
                            number: payment.order.number,
                            table: payment.table.label,
                          })}
                        </td>
                        <td className="px-4 py-2">
                          {t(`methods.${payment.method}`)}
                          {payment.note ? (
                            <span className="block text-xs text-ink-muted">{payment.note}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2 tabular-nums">
                          {money(payment.amount, payment.currency)}
                          {payment.chargeAmount !== null && payment.chargeCurrency ? (
                            <span className="block text-xs text-ink-muted">
                              {t('charged', {
                                amount: money(payment.chargeAmount, payment.chargeCurrency),
                              })}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2">
                          <span className="flex flex-col items-start gap-1">
                            <Badge tone={STATUS_TONE[payment.status]}>
                              {t(`statuses.${payment.status}`)}
                            </Badge>
                            {payment.refundRequestedAt && payment.status === 'SUCCEEDED' ? (
                              <span className="text-xs text-ink-muted">{t('refundRequested')}</span>
                            ) : null}
                            {payment.failureReason ? (
                              <span className="text-xs text-danger">
                                {payment.failureReason === 'checkout_failed' ||
                                payment.failureReason === 'refund_failed'
                                  ? t(`failure.${payment.failureReason}`)
                                  : payment.failureReason}
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          {payment.recordedBy?.name ??
                            (payment.method === 'ONLINE' ? t('guest') : '—')}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          <PaymentActions
                            payment={payment}
                            syncing={sync.isPending && sync.variables === payment.id}
                            onSync={() => sync.mutate(payment.id)}
                            onAction={(kind) => setAction({ kind, payment })}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {action ? (
        <ReasonDialog
          key={`${action.kind}-${action.payment.id}`}
          action={action}
          money={money}
          onClose={() => setAction(null)}
        />
      ) : null}
    </div>
  );
}

function PaymentActions({
  payment,
  syncing,
  onSync,
  onAction,
}: {
  payment: Payment;
  syncing: boolean;
  onSync: () => void;
  onAction: (kind: Action['kind']) => void;
}) {
  const t = useTranslations('admin.payments');
  if (payment.status === 'PENDING' && payment.method === 'ONLINE') {
    return (
      <Button variant="ghost" size="sm" disabled={syncing} onClick={onSync}>
        {t('checkStatus')}
      </Button>
    );
  }
  if (payment.status !== 'SUCCEEDED') return null;
  if (payment.provider === 'manual') {
    return (
      <Button variant="ghost" size="sm" className="text-danger" onClick={() => onAction('void')}>
        {t('void')}
      </Button>
    );
  }
  if (payment.refundRequestedAt) return null;
  return (
    <Button variant="ghost" size="sm" className="text-danger" onClick={() => onAction('refund')}>
      {t('refund')}
    </Button>
  );
}

function IssuesSection({
  issues,
  loading,
  failed,
  money,
  onShowOrder,
  onSync,
  syncing,
}: {
  issues: ReconciliationIssue[] | undefined;
  loading: boolean;
  failed: boolean;
  money: (amount: number, currency?: string) => string;
  onShowOrder: (orderId: string) => void;
  onSync: (paymentId: string) => void;
  syncing: string | null | undefined;
}) {
  const t = useTranslations('admin.payments');
  const tCommon = useTranslations('common');
  const [expanded, setExpanded] = useState(false);
  if (loading) return null;
  const shown = expanded ? issues : issues?.slice(0, ISSUES_PREVIEW);

  return (
    <section
      aria-labelledby="payment-issues"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-raised p-5"
    >
      <h3 id="payment-issues" className="text-lg font-semibold">
        {t('issuesTitle')}
      </h3>
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {tCommon('errors.generic')}
        </p>
      ) : !issues || issues.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('noIssues')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {(shown ?? []).map((issue) => (
            <li
              key={`${issue.kind}-${issue.order.id}-${issue.paymentId ?? ''}`}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={
                    issue.kind === 'PENDING_TOO_LONG' || issue.kind === 'REFUND_PENDING'
                      ? 'size-2 shrink-0 rounded-full bg-status-preparing'
                      : 'size-2 shrink-0 rounded-full bg-danger'
                  }
                />
                {t(`issues.${issue.kind}`, {
                  number: issue.order.number,
                  table: issue.order.table.label,
                  amount: money(issue.order.amountPaid, issue.order.currency),
                  total: money(issue.order.total, issue.order.currency),
                })}
              </span>
              {issue.kind === 'PENDING_TOO_LONG' && issue.paymentId ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={syncing === issue.paymentId}
                  onClick={() => onSync(issue.paymentId ?? '')}
                >
                  {t('checkStatus')}
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => onShowOrder(issue.order.id)}>
                  {t('showOrder')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {issues && issues.length > ISSUES_PREVIEW ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t('showFewer') : t('showAllIssues', { count: issues.length })}
        </Button>
      ) : null}
    </section>
  );
}

function ReasonDialog({
  action,
  money,
  onClose,
}: {
  action: Action;
  money: (amount: number, currency?: string) => string;
  onClose: () => void;
}) {
  const t = useTranslations('admin.payments');
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);
  const { payment, kind } = action;
  const amount = money(payment.amount, payment.currency);

  const submit = useMutation({
    mutationFn: () =>
      kind === 'refund'
        ? api.payments.refund(payment.id, { reason: reason.trim() })
        : api.payments.void(payment.id, { reason: reason.trim() }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.payments });
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders });
      onClose();
    },
  });

  return (
    <FormDialog
      open
      title={kind === 'refund' ? t('refundTitle', { amount }) : t('voidTitle', { amount })}
      onClose={onClose}
      pending={submit.isPending}
      error={errorMessage(submit.error)}
      onSubmit={() => {
        const ok = reason.trim().length > 0;
        setInvalid(!ok);
        if (ok) submit.mutate();
      }}
    >
      <p className="text-sm text-ink-muted">
        {kind === 'refund' ? t('refundHelp') : t('voidHelp')}
      </p>
      <Textarea
        label={t('reason')}
        placeholder={t('reasonPlaceholder')}
        required
        maxLength={300}
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        error={invalid ? t('reasonRequired') : undefined}
      />
    </FormDialog>
  );
}
