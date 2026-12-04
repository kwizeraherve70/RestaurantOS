import { useCallback, useRef, useState } from 'react';

/**
 * Short alert tone for new orders / ready orders. Browsers only allow audio after a user
 * gesture, so staff switch it on once per device (remembered in localStorage).
 */
export function useAlertSound(storageKey: string) {
  const [enabled, setEnabledState] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(storageKey) === 'on';
    } catch {
      return false;
    }
  });
  const contextRef = useRef<AudioContext | null>(null);

  const ensureContext = useCallback(() => {
    if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
    contextRef.current ??= new AudioContext();
    if (contextRef.current.state === 'suspended') void contextRef.current.resume();
    return contextRef.current;
  }, []);

  const play = useCallback(() => {
    if (!enabled) return;
    const context = ensureContext();
    if (!context) return;
    const start = context.currentTime;
    for (const [offset, frequency] of [
      [0, 880],
      [0.18, 1175],
    ] as const) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.16);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.17);
    }
  }, [enabled, ensureContext]);

  const setEnabled = useCallback(
    (next: boolean) => {
      setEnabledState(next);
      try {
        window.localStorage.setItem(storageKey, next ? 'on' : 'off');
      } catch {
        // Not remembered; still works for this page.
      }
      // Called from a click, so this unlocks audio for the page.
      if (next) ensureContext();
    },
    [storageKey, ensureContext],
  );

  return { enabled, setEnabled, play };
}
