import type { MenuItem, MenuResponse, Modifier, ModifierGroup } from '@resto/shared';

import type { CartLine } from './cart-store';

export type CartLineProblem = 'unavailable' | 'optionUnavailable' | 'optionsChanged';

export interface ResolvedCartLine {
  line: CartLine;
  item: MenuItem | null;
  modifiers: { group: ModifierGroup; modifier: Modifier }[];
  unitPrice: number;
  lineTotal: number;
  problem: CartLineProblem | null;
}

export interface MenuIndex {
  items: Map<string, MenuItem>;
  groups: Map<string, ModifierGroup>;
  modifiers: Map<string, { group: ModifierGroup; modifier: Modifier }>;
}

export function indexMenu(menu: MenuResponse): MenuIndex {
  const items = new Map<string, MenuItem>();
  for (const category of menu.categories)
    for (const item of category.items) items.set(item.id, item);
  const groups = new Map(menu.modifierGroups.map((group) => [group.id, group]));
  const modifiers = new Map<string, { group: ModifierGroup; modifier: Modifier }>();
  for (const group of menu.modifierGroups) {
    for (const modifier of group.modifiers) modifiers.set(modifier.id, { group, modifier });
  }
  return { items, groups, modifiers };
}

/** Why a set of chosen options cannot be ordered for this item, or null when it can. */
export function selectionProblem(
  item: MenuItem,
  modifierIds: readonly string[],
  index: MenuIndex,
): CartLineProblem | null {
  const chosen = modifierIds.map((id) => index.modifiers.get(id));
  if (chosen.some((entry) => !entry || !item.modifierGroupIds.includes(entry.group.id))) {
    return 'optionsChanged';
  }
  if (chosen.some((entry) => entry && !entry.modifier.available)) return 'optionUnavailable';
  for (const groupId of item.modifierGroupIds) {
    const group = index.groups.get(groupId);
    if (!group) continue;
    const count = chosen.filter((entry) => entry?.group.id === groupId).length;
    if (count < group.minSelect || count > group.maxSelect) return 'optionsChanged';
  }
  return null;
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
