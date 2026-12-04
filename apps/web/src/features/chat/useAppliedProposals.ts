'use client';

import { useCallback, useState } from 'react';

/**
 * Ids of suggestions the guest already confirmed at this table, kept in sessionStorage so a
 * reload cannot apply the same suggestion twice.
 */
export function useAppliedProposals(qrToken: string): [ReadonlySet<string>, (id: string) => void] {
  const storageKey = `resto-chat-applied:${qrToken}`;
  const [applied, setApplied] = useState<ReadonlySet<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? '[]');
      return new Set(Array.isArray(raw) ? raw.filter((id) => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  });

  const markApplied = useCallback(
    (id: string) => {
      setApplied((current) => {
        const next = new Set(current).add(id);
        try {
          window.sessionStorage.setItem(storageKey, JSON.stringify([...next]));
        } catch {
          // Storage unavailable: remember in memory only.
        }
        return next;
      });
    },
    [storageKey],
  );

  return [applied, markApplied];
}
