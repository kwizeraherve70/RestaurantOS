/** Basis points → the percentage typed in the form (1850 → "18.5"). */
export function bpsToPercent(bps: number): string {
  return (bps / 100).toString();
}

/** Form percentage → basis points, accepting "18", "18.5" or "18,5"; NaN when not a number. */
export function percentToBps(value: string): number {
  const trimmed = value.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}
