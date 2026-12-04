'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { createContext, use, useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { GuestSessionResponse } from '@resto/shared';

import { RealtimeProvider } from '@/components/common/RealtimeProvider';
import { Button } from '@/components/ui/Button';
import { api, ApiError } from '@/lib/api-client';
import { createCartStore } from '@/features/cart/cart-store';
import type { CartStore } from '@/features/cart/cart-store';

interface GuestContextValue {
  qrToken: string;
  guest: GuestSessionResponse;
  cart: CartStore;
  /** Joins the table again (after the session was closed by staff). */
  rejoin: () => void;
}

const GuestContext = createContext<GuestContextValue | null>(null);

export function useGuest(): GuestContextValue {
  const value = use(GuestContext);
  if (!value) throw new Error('useGuest must be used inside GuestSessionProvider');
  return value;
}

export function useCart() {
  const { cart } = useGuest();
  const state = useSyncExternalStore(cart.subscribe, cart.getSnapshot, cart.getServerSnapshot);
  return { cart, ...state };
}

export interface GuestSessionProviderProps {
  qrToken: string;
  children: ReactNode;
}

/**
 * Joins the table's session from the QR token (the API sets the guest cookie), then opens the
 * realtime socket for that session. Everything under /t/[qrToken] renders inside it.
 */
export function GuestSessionProvider({ qrToken, children }: GuestSessionProviderProps) {
  const t = useTranslations('customer.session');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const [cart] = useState(() => createCartStore(`resto-cart:${qrToken}`));
  const sessionKey = useMemo(() => ['guest', 'session', qrToken] as const, [qrToken]);

  const session = useQuery({
    queryKey: sessionKey,
    queryFn: () => api.tables.join(qrToken),
    staleTime: Infinity,
    // Re-joining on every socket reconnect is pointless: the session only changes on close.
    meta: { resync: false },
    retry: (failureCount, error) =>
      !(error instanceof ApiError && [404, 400, 429].includes(error.status)) && failureCount < 2,
  });

  const rejoin = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: sessionKey });
  }, [queryClient, sessionKey]);

  const value = useMemo(
    () => (session.data ? { qrToken, guest: session.data, cart, rejoin } : null),
    [qrToken, session.data, cart, rejoin],
  );

  if (session.isPending) {
    return (
      <p role="status" className="p-8 text-center text-ink-muted">
        {tCommon('states.loading')}
      </p>
    );
  }

  if (!value) {
    const error = session.error;
    const invalidCode = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-12">
        <h1 className="font-display text-2xl font-semibold">
          {invalidCode ? t('invalidTitle') : tCommon('errors.generic')}
        </h1>
        {invalidCode ? <p className="text-ink-muted">{t('invalidBody')}</p> : null}
        {invalidCode ? null : (
          <Button className="self-start" onClick={() => void session.refetch()}>
            {tCommon('actions.retry')}
          </Button>
        )}
      </main>
    );
  }

  return (
    <GuestContext value={value}>
      <RealtimeProvider connectKey={value.guest.session.id}>{children}</RealtimeProvider>
    </GuestContext>
  );
}
