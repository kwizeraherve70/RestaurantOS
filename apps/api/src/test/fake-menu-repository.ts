import type { Category, MenuItem, Modifier, ModifierGroup } from '@resto/shared';

import type { AuditEntry, MenuRepository } from '@/modules/menu/menu.repository';

export interface FakeMenuState {
  categories: Map<string, Category>;
  items: Map<string, MenuItem>;
  groups: Map<string, Omit<ModifierGroup, 'modifiers'>>;
  modifiers: Map<string, Modifier>;
  audit: AuditEntry[];
}

function bySortOrder<T extends { sortOrder: number }>(values: Iterable<T>): T[] {
  return [...values].sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Small fictional menu: one visible and one hidden category, a size group. */
export function seedFakeMenu(): FakeMenuState {
  const categories: Category[] = [
    { id: 'cat_mains', name: { en: 'Mains', fr: 'Plats' }, sortOrder: 0, visible: true },
    { id: 'cat_secret', name: { en: 'Staff specials' }, sortOrder: 1, visible: false },
    { id: 'cat_empty', name: { en: 'Desserts' }, sortOrder: 2, visible: true },
  ];
  const item = (overrides: Partial<MenuItem> & Pick<MenuItem, 'id' | 'name'>): MenuItem => ({
    categoryId: 'cat_mains',
    description: null,
    price: 5000,
    imageUrl: null,
    tags: [],
    allergens: [],
    available: true,
    visible: true,
    prepStation: 'grill',
    sortOrder: 0,
    modifierGroupIds: [],
    ...overrides,
  });
  const items: MenuItem[] = [
    item({ id: 'item_brochette', name: { en: 'Goat brochette' }, modifierGroupIds: ['grp_size'] }),
    item({ id: 'item_fish', name: { en: 'Grilled tilapia' }, price: 9000, sortOrder: 1 }),
    item({ id: 'item_hidden', name: { en: 'Off-menu stew' }, visible: false, sortOrder: 2 }),
    item({ id: 'item_staff', name: { en: 'Staff meal' }, categoryId: 'cat_secret' }),
  ];
  const groups = [
    { id: 'grp_size', name: { en: 'Size' }, minSelect: 1, maxSelect: 1, sortOrder: 0 },
    { id: 'grp_unused', name: { en: 'Sauce' }, minSelect: 0, maxSelect: 2, sortOrder: 1 },
  ];
  const modifiers: Modifier[] = [
    {
      id: 'mod_regular',
      groupId: 'grp_size',
      name: { en: 'Regular' },
      priceDelta: 0,
      available: true,
      sortOrder: 0,
    },
    {
      id: 'mod_large',
      groupId: 'grp_size',
      name: { en: 'Large' },
      priceDelta: 1000,
      available: true,
      sortOrder: 1,
    },
  ];
  return {
    categories: new Map(categories.map((value) => [value.id, value])),
    items: new Map(items.map((value) => [value.id, value])),
    groups: new Map(groups.map((value) => [value.id, value])),
    modifiers: new Map(modifiers.map((value) => [value.id, value])),
    audit: [],
  };
}

/** In-memory `MenuRepository` mirroring the Prisma one's behaviour (including cascades). */
export function createFakeMenuRepository(state: FakeMenuState = seedFakeMenu()) {
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}_new_${++counter}`;

  const withModifiers = (group: Omit<ModifierGroup, 'modifiers'>): ModifierGroup => ({
    ...group,
    modifiers: bySortOrder([...state.modifiers.values()].filter((mod) => mod.groupId === group.id)),
  });
  const mustGet = <T>(map: Map<string, T>, id: string): T => {
    const value = map.get(id);
    if (!value) throw new Error(`Record ${id} not found`);
    return value;
  };
  const definedOnly = <T extends object>(value: T): Partial<T> =>
    Object.fromEntries(
      Object.entries(value).filter(([, entry]) => entry !== undefined),
    ) as Partial<T>;

  const repository: MenuRepository = {
    async loadMenu() {
      return {
        categories: bySortOrder(state.categories.values()),
        items: bySortOrder(state.items.values()),
        modifierGroups: bySortOrder(state.groups.values()).map(withModifiers),
      };
    },

    findCategory: async (id) => state.categories.get(id) ?? null,
    countItemsInCategory: async (id) =>
      [...state.items.values()].filter((item) => item.categoryId === id).length,
    async createCategory(data) {
      const category: Category = {
        id: nextId('cat'),
        sortOrder: 0,
        visible: true,
        ...definedOnly(data),
        name: data.name,
      };
      state.categories.set(category.id, category);
      return category;
    },
    async updateCategory(id, data) {
      const category = { ...mustGet(state.categories, id), ...definedOnly(data) };
      state.categories.set(id, category);
      return category;
    },
    async deleteCategory(id) {
      state.categories.delete(id);
    },

    findItem: async (id) => state.items.get(id) ?? null,
    async createItem(data) {
      const item: MenuItem = {
        id: nextId('item'),
        description: null,
        imageUrl: null,
        tags: [],
        allergens: [],
        available: true,
        visible: true,
        prepStation: null,
        sortOrder: 0,
        modifierGroupIds: [],
        ...definedOnly(data),
        categoryId: data.categoryId,
        name: data.name,
        price: data.price,
      };
      state.items.set(item.id, item);
      return item;
    },
    async updateItem(id, data, audit) {
      if (audit) state.audit.push(audit);
      const item = { ...mustGet(state.items, id), ...definedOnly(data) } as MenuItem;
      state.items.set(id, item);
      return item;
    },
    async deleteItem(id) {
      state.items.delete(id);
    },

    findModifierGroup: async (id) => {
      const group = state.groups.get(id);
      return group ? withModifiers(group) : null;
    },
    findExistingModifierGroupIds: async (ids) => ids.filter((id) => state.groups.has(id)),
    async createModifierGroup(data) {
      const group = { id: nextId('grp'), sortOrder: 0, ...data };
      state.groups.set(group.id, group);
      return withModifiers(group);
    },
    async updateModifierGroup(id, data) {
      const group = { ...mustGet(state.groups, id), ...definedOnly(data) };
      state.groups.set(id, group);
      return withModifiers(group);
    },
    async deleteModifierGroup(id) {
      state.groups.delete(id);
      for (const modifier of [...state.modifiers.values()]) {
        if (modifier.groupId === id) state.modifiers.delete(modifier.id);
      }
      for (const item of state.items.values()) {
        item.modifierGroupIds = item.modifierGroupIds.filter((groupId) => groupId !== id);
      }
    },

    findModifier: async (id) => state.modifiers.get(id) ?? null,
    async createModifier(groupId, data) {
      const modifier: Modifier = {
        id: nextId('mod'),
        groupId,
        priceDelta: 0,
        available: true,
        sortOrder: 0,
        ...definedOnly(data),
        name: data.name,
      };
      state.modifiers.set(modifier.id, modifier);
      return modifier;
    },
    async updateModifier(id, data, audit) {
      if (audit) state.audit.push(audit);
      const modifier = { ...mustGet(state.modifiers, id), ...definedOnly(data) };
      state.modifiers.set(id, modifier);
      return modifier;
    },
    async deleteModifier(id) {
      state.modifiers.delete(id);
    },
  };

  return { repository, state };
}
