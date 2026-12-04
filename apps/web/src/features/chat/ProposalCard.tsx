'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { CartProposal } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { formatMoney } from '@/lib/format';

import type { ProposalState } from './proposals';

export interface ProposalCardProps {
  proposal: CartProposal;
  state: ProposalState;
  applied: boolean;
  currency: string;
  onConfirm: () => void;
}

/** A cart change the assistant suggested; nothing changes until the guest taps it. */
export function ProposalCard({ proposal, state, applied, currency, onConfirm }: ProposalCardProps) {
  const t = useTranslations('customer.chat.proposal');
  const locale = useLocale();
  const isAdd = proposal.action === 'add';

  const title = isAdd
    ? t('addTitle', { quantity: proposal.line.quantity, name: proposal.itemName })
    : t('removeTitle', { quantity: proposal.quantity, name: proposal.itemName });

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3">
      <div>
        <p className="font-medium">{title}</p>
        {isAdd && proposal.optionNames.length > 0 ? (
          <p className="text-sm text-ink-muted">{proposal.optionNames.join(', ')}</p>
        ) : null}
        {isAdd && proposal.line.notes ? (
          <p className="text-sm text-ink-muted">“{proposal.line.notes}”</p>
        ) : null}
        {isAdd ? (
          <p className="text-sm tabular-nums">
            {formatMoney(proposal.unitPrice * proposal.line.quantity, currency, locale)}
          </p>
        ) : null}
      </div>
      {applied ? (
        <p role="status" className="text-sm font-medium text-status-ready">
          {isAdd ? t('added') : t('removed')}
        </p>
      ) : state === 'ready' ? (
        <Button size="sm" variant={isAdd ? 'primary' : 'secondary'} onClick={onConfirm}>
          {isAdd ? t('confirmAdd') : t('confirmRemove')}
        </Button>
      ) : (
        <p className="text-sm text-ink-muted">
          {state === 'unavailable' ? t('unavailable') : t('lineGone')}
        </p>
      )}
    </div>
  );
}
