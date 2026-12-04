import { selectionProblem } from '@resto/shared';
import type { CartLineProblem, MenuIndex, MenuItem, Modifier, ModifierGroup } from '@resto/shared';

import type { CartLine } from './cart-store';

export { indexMenu, selectionProblem } from '@resto/shared';
export type { CartLineProblem, MenuIndex } from '@resto/shared';

export interface ResolvedCartLine {
  line: CartLine;
  item: MenuItem | null;
  modifiers: { group: ModifierGroup; modifier: Modifier }[];
  unitPrice: number;
  lineTotal: number;
  problem: CartLineProblem | null;
}

/**
 * Prices each cart line from the current menu (the API re-prices on submit; this is what the
 * guest sees meanwhile) and flags lines that can no longer be ordered.
 */
export function resolveCart(lines: readonly CartLine[], index: MenuIndex): ResolvedCartLine[] {
  return lines.map((line) => {
    const item = index.items.get(line.menuItemId) ?? null;
    const modifiers = line.modifierIds.flatMap((id) => {
      const entry = index.modifiers.get(id);
      return entry ? [entry] : [];
    });
    const unitPrice =
      (item?.price ?? 0) + modifiers.reduce((sum, entry) => sum + entry.modifier.priceDelta, 0);
    const problem: CartLineProblem | null = !item?.available
      ? 'unavailable'
      : selectionProblem(item, line.modifierIds, index);
    return { line, item, modifiers, unitPrice, lineTotal: unitPrice * line.quantity, problem };
  });
}
