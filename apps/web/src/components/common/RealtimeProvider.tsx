'use client';

import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Socket } from 'socket.io-client';

import type { RealtimeEvent } from '@resto/shared';

import { createSocket } from '@/lib/socket';

export type ConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'offline';

interface RealtimeContextValue {
  socket: Socket | null;
  status: ConnectionStatus;
}

const RealtimeContext = createContext<RealtimeContextValue>({ socket: null, status: 'offline' });

export interface RealtimeProviderProps {
  /**
   * Connects while set; a new value reconnects (e.g. a guest's new table session, so the
   * socket joins the right room). Null keeps the socket closed.
   */
  connectKey: string | null;
  children: ReactNode;
}

/**
 * One socket per screen. Every (re)connect refetches all queries: events are not replayed,
 * so REST is the source of truth and events only say "something changed".
 */
export function RealtimeProvider({ connectKey, children }: RealtimeProviderProps) {
  const queryClient = useQueryClient();
  const socket = useMemo(() => (connectKey ? createSocket() : null), [connectKey]);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');

  useEffect(() => {
    if (!socket) return;
    const onConnect = () => {
      setStatus('online');
      void queryClient.invalidateQueries({ predicate: (query) => query.meta?.resync !== false });
    };
    const onDisconnect = () => setStatus(socket.active ? 'reconnecting' : 'offline');
    const onError = () => setStatus(socket.active ? 'reconnecting' : 'offline');
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onError);
    socket.connect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onError);
      socket.disconnect();
    };
  }, [socket, queryClient]);

  const value = useMemo<RealtimeContextValue>(
    () => ({ socket, status: socket ? status : 'offline' }),
    [socket, status],
  );
  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

export function useConnectionStatus(): ConnectionStatus {
  return use(RealtimeContext).status;
}

/** Runs `handler` for every `event` received while mounted. */
export function useRealtimeEvent(event: RealtimeEvent, handler: (payload: unknown) => void) {
  const { socket } = use(RealtimeContext);
  const onEvent = useEffectEvent(handler);
  useEffect(() => {
    if (!socket) return;
    const listener = (payload: unknown) => onEvent(payload);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [socket, event]);
}
