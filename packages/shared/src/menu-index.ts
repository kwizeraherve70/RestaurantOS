import type { Locale } from './enums/locale';
import type { LocalizedText } from './schemas/localized-text';
import type { MenuItem, MenuResponse, Modifier, ModifierGroup } from './schemas/menu';

/** Menu text in the requested locale, falling back to English. */
export function localize(text: LocalizedText, locale: Locale): string {
  return text[locale] ?? text.en;
}

/** Why a cart line cannot be ordered as chosen. */
export type CartLineProblem = 'unavailable' | 'optionUnavailable' | 'optionsChanged';

export interface MenuIndex {
  items: Map<string, MenuItem>;
  groups: Map<string, ModifierGroup>;
  modifiers: Map<string, { group: ModifierGroup; modifier: Modifier }>;
}

/** Lookup tables over a menu response (used by the web cart and the AI tools). */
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
