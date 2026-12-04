import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

const tones = {
  neutral: 'border-line bg-surface text-ink',
  new: 'border-status-new bg-surface-raised text-status-new',
  preparing: 'border-status-preparing bg-surface-raised text-status-preparing',
  ready: 'border-status-ready bg-surface-raised text-status-ready',
  danger: 'border-danger bg-surface-raised text-danger',
  brand: 'border-brand bg-brand text-brand-contrast',
} as const;

export type BadgeTone = keyof typeof tones;

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

/** Pill label; always carries text so status is never colour alone. */
export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
