'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { AI_MESSAGE_MAX_LENGTH, API_ERROR_CODES, indexMenu } from '@resto/shared';
import type { CartProposal, GuestChatState } from '@resto/shared';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useCart, useGuest } from '@/features/guest/GuestSessionProvider';
import { api, ApiError, queryKeys } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import { ProposalCard } from './ProposalCard';
import { applyProposal, proposalState } from './proposals';
import { useAppliedProposals } from './useAppliedProposals';

export interface AssistantChatProps {
  open: boolean;
  onClose: () => void;
}

const SUGGESTIONS = ['recommend', 'vegetarian', 'cart'] as const;

type ChatErrorKey = 'unavailable' | 'limit' | 'busy' | 'rateLimited' | 'ended';

function errorKey(error: unknown): ChatErrorKey {
  if (!(error instanceof ApiError)) return 'unavailable';
  if (error.status === 401) return 'ended';
  switch (error.code) {
    case API_ERROR_CODES.aiLimitReached:
      return 'limit';
    case API_ERROR_CODES.aiBusy:
      return 'busy';
    case API_ERROR_CODES.rateLimited:
      return 'rateLimited';
    default:
      return 'unavailable';
  }
}

/** The guest's conversation with the dining assistant, in a bottom sheet. */
export function AssistantChat({ open, onClose }: AssistantChatProps) {
  const t = useTranslations('customer.chat');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { qrToken, rejoin } = useGuest();
  const { cart, lines } = useCart();
  const [draft, setDraft] = useState('');
  const [handoffCalled, setHandoffCalled] = useState(false);
  const [applied, markApplied] = useAppliedProposals(qrToken);
  const endRef = useRef<HTMLDivElement>(null);

  const menu = useQuery({ queryKey: queryKeys.menu, queryFn: api.menu.get, enabled: open });
  const chat = useQuery({
    queryKey: queryKeys.guestChat,
    queryFn: api.ai.chatState,
    enabled: open,
    retry: false,
  });
  const index = useMemo(() => (menu.data ? indexMenu(menu.data) : null), [menu.data]);

  const send = useMutation({
    mutationFn: (message: string) =>
      api.ai.send({
        message,
        locale,
        cart: lines.map(({ key, menuItemId, quantity, modifierIds, notes }) => ({
          key,
          menuItemId,
          quantity,
          modifierIds,
          ...(notes ? { notes } : {}),
        })),
      }),
    onSuccess: (response) => {
      queryClient.setQueryData<GuestChatState>(queryKeys.guestChat, (old) =>
        old
          ? {
              ...old,
              conversationId: response.conversationId,
              messages: [...old.messages, ...response.messages],
              remainingMessages: response.remainingMessages,
            }
          : old,
      );
      if (response.handoff) {
        setHandoffCalled(true);
        void queryClient.invalidateQueries({ queryKey: queryKeys.guestRequests });
      }
    },
    onError: (_error, message) => setDraft(message),
  });

  const messages = chat.data?.messages ?? [];
  const pendingText = send.isPending ? send.variables : null;

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, pendingText]);

  function submit(text: string) {
    const message = text.trim();
    if (!message || send.isPending) return;
    setDraft('');
    send.mutate(message);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submit(draft);
  }

  function confirm(proposal: CartProposal) {
    applyProposal(cart, proposal, lines);
    markApplied(proposal.id);
  }

  const remaining = chat.data?.remainingMessages ?? 0;
  const limitReached = chat.data !== undefined && remaining === 0;
  const currency = menu.data?.currency ?? 'RWF';
  const sendError = send.error ? errorKey(send.error) : null;

  const composer = (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <div className="flex items-end gap-2">
        <label className="sr-only" htmlFor="assistant-message">
          {t('inputLabel')}
        </label>
        <textarea
          id="assistant-message"
          rows={1}
          value={draft}
          maxLength={AI_MESSAGE_MAX_LENGTH}
          disabled={limitReached || !chat.data?.enabled}
          placeholder={t('inputPlaceholder')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit(draft);
            }
          }}
          className="min-h-11 flex-1 resize-none rounded-lg border border-line bg-surface-raised px-3 py-2.5 text-base focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none disabled:opacity-60"
        />
        <Button type="submit" disabled={!draft.trim() || send.isPending || limitReached}>
          {t('send')}
        </Button>
      </div>
      {chat.data && remaining > 0 && remaining <= 5 ? (
        <p className="text-xs text-ink-muted">{t('remaining', { count: remaining })}</p>
      ) : null}
    </form>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('title')}
      closeLabel={tCommon('actions.close')}
      variant="sheet"
      footer={composer}
    >
      {chat.isPending ? (
        <p role="status" className="text-ink-muted">
          {tCommon('states.loading')}
        </p>
      ) : chat.error || !chat.data?.enabled ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>{t(`errors.${chat.error ? errorKey(chat.error) : 'unavailable'}`)}</p>
          {chat.error instanceof ApiError && chat.error.status === 401 ? (
            <Button variant="secondary" onClick={rejoin}>
              {t('startAgain')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">{t('disclaimer')}</p>
          <ol
            aria-live="polite"
            aria-label={t('conversationLabel')}
            className="flex flex-col gap-3"
          >
            {messages.map((message) => (
              <li
                key={message.id}
                className={cn(
                  'flex flex-col gap-2',
                  message.role === 'user' ? 'items-end' : 'items-start',
                )}
              >
                <p className="sr-only">{message.role === 'user' ? t('you') : t('assistant')}</p>
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-2.5 whitespace-pre-line',
                    message.role === 'user'
                      ? 'rounded-br-md bg-brand text-brand-contrast'
                      : 'rounded-bl-md border border-line bg-surface-raised',
                  )}
                >
                  {message.content}
                </div>
                {message.proposals.length > 0 && index ? (
                  <div className="flex w-full max-w-[85%] flex-col gap-2">
                    {message.proposals.map((proposal) => (
                      <ProposalCard
                        key={proposal.id}
                        proposal={proposal}
                        state={proposalState(proposal, index, lines)}
                        applied={applied.has(proposal.id)}
                        currency={currency}
                        onConfirm={() => confirm(proposal)}
                      />
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
            {pendingText ? (
              <li className="flex flex-col items-end gap-2">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2.5 whitespace-pre-line text-brand-contrast opacity-80">
                  {pendingText}
                </div>
                <p role="status" className="self-start text-sm text-ink-muted">
                  {t('thinking')}
                </p>
              </li>
            ) : null}
          </ol>

          {messages.length === 0 && !pendingText ? (
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => submit(t(`suggestions.${key}`))}
                  className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface-raised px-4 text-sm focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
                >
                  {t(`suggestions.${key}`)}
                </button>
              ))}
            </div>
          ) : null}

          {handoffCalled ? (
            <p role="status" className="text-sm font-medium text-status-ready">
              {t('handoff')}
            </p>
          ) : null}
          {sendError ? (
            <div role="alert" className="flex flex-col items-start gap-2 text-sm">
              <p className="text-danger">{t(`errors.${sendError}`)}</p>
              {sendError === 'ended' ? (
                <Button variant="secondary" size="sm" onClick={rejoin}>
                  {t('startAgain')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {limitReached ? <p className="text-sm text-ink-muted">{t('errors.limit')}</p> : null}
          <div ref={endRef} />
        </div>
      )}
    </Dialog>
  );
}
