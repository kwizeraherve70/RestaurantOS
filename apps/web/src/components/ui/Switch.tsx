import { cn } from '@/lib/cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** Visible text next to the switch; defaults to `label`. Use `hideLabel` for icon-only rows. */
  hideLabel?: boolean;
  disabled?: boolean;
}

/** On/off control (`role="switch"`), 44 px tall tap target. */
export function Switch({ checked, onChange, label, hideLabel, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={hideLabel ? label : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-11 items-center gap-3 rounded-lg text-sm focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-block h-6 w-11 shrink-0 rounded-full transition-colors',
          checked ? 'bg-status-ready' : 'bg-line',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0 block size-5 rounded-full bg-surface-raised shadow transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-0.5',
          )}
        />
      </span>
      {hideLabel ? null : <span>{label}</span>}
    </button>
  );
}
