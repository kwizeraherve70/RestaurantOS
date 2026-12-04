'use client';

import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  /** `sheet` slides up from the bottom on phones (customer item detail, cart). */
  variant?: 'dialog' | 'sheet';
  children: ReactNode;
  footer?: ReactNode;
}

/** Native `<dialog>` (focus trap, Esc, backdrop) driven by the `open` prop. */
export function Dialog({
  open,
  onClose,
  title,
  closeLabel,
  variant = 'dialog',
  children,
  footer,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop lands on the <dialog> element itself.
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'bg-surface-raised text-ink backdrop:bg-ink/50',
        variant === 'sheet'
          ? 'mx-auto mt-auto mb-0 max-h-[90dvh] w-full max-w-lg rounded-t-3xl sm:mb-auto sm:rounded-3xl'
          : 'm-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg rounded-2xl',
      )}
    >
      {open ? (
        <div className="flex max-h-[90dvh] flex-col">
          <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="-m-2 inline-flex size-11 items-center justify-center rounded-full text-2xl leading-none text-ink-muted hover:bg-line/50 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
            >
              <span aria-hidden="true">×</span>
            </button>
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <footer className="border-t border-line px-5 py-4">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
