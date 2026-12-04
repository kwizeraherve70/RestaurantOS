import { Prisma } from '@resto/db';
import type { PrismaClient } from '@resto/db';
import { localizedTextSchema } from '@resto/shared';
import type {
  Category,
  CreateCategoryInput,
  CreateMenuItemInput,
  CreateModifierGroupInput,
  CreateModifierInput,
  MenuItem,
  Modifier,
  ModifierGroup,
  UpdateCategoryInput,
  UpdateMenuItemInput,
  UpdateModifierGroupInput,
  UpdateModifierInput,
} from '@resto/shared';

/** A row for `AuditLog`, written in the same transaction as the change it describes. */
export interface AuditEntry {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  before: Prisma.InputJsonValue;
  after: Prisma.InputJsonValue;
}

export interface MenuSnapshot {
  categories: Category[];
  items: MenuItem[];
  modifierGroups: ModifierGroup[];
}

export interface MenuRepository {
  loadMenu(): Promise<MenuSnapshot>;

  findCategory(id: string): Promise<Category | null>;
  countItemsInCategory(id: string): Promise<number>;
  createCategory(data: CreateCategoryInput): Promise<Category>;
  updateCategory(id: string, data: UpdateCategoryInput): Promise<Category>;
  deleteCategory(id: string): Promise<void>;

  findItem(id: string): Promise<MenuItem | null>;
  createItem(data: CreateMenuItemInput): Promise<MenuItem>;
  updateItem(id: string, data: UpdateMenuItemInput, audit: AuditEntry | null): Promise<MenuItem>;
  deleteItem(id: string): Promise<void>;

  findModifierGroup(id: string): Promise<ModifierGroup | null>;
  /** Returns the subset of `ids` that exist. */
  findExistingModifierGroupIds(ids: readonly string[]): Promise<string[]>;
  createModifierGroup(data: CreateModifierGroupInput): Promise<ModifierGroup>;
  updateModifierGroup(id: string, data: UpdateModifierGroupInput): Promise<ModifierGroup>;
  deleteModifierGroup(id: string): Promise<void>;

  findModifier(id: string): Promise<Modifier | null>;
  createModifier(groupId: string, data: CreateModifierInput): Promise<Modifier>;
  updateModifier(
    id: string,
    data: UpdateModifierInput,
    audit: AuditEntry | null,
  ): Promise<Modifier>;
  deleteModifier(id: string): Promise<void>;
}

// ─── Mapping ──────────────────────────────────────────────────────────────

const itemInclude = {
  modifierGroups: { select: { modifierGroupId: true }, orderBy: { sortOrder: 'asc' } },
} as const satisfies Prisma.MenuItemInclude;

const groupInclude = {
  modifiers: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
} as const satisfies Prisma.ModifierGroupInclude;

type ItemRow = Prisma.MenuItemGetPayload<{ include: typeof itemInclude }>;
type GroupRow = Prisma.ModifierGroupGetPayload<{ include: typeof groupInclude }>;
type CategoryRow = Prisma.CategoryGetPayload<object>;
type ModifierRow = Prisma.ModifierGetPayload<object>;

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: localizedTextSchema.parse(row.name),
    sortOrder: row.sortOrder,
    visible: row.visible,
  };
}

function toItem(row: ItemRow): MenuItem {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: localizedTextSchema.parse(row.name),
    description: row.description === null ? null : localizedTextSchema.parse(row.description),
    price: row.price,
    imageUrl: row.imageUrl,
    tags: row.tags,
    allergens: row.allergens,
    available: row.available,
    visible: row.visible,
    prepStation: row.prepStation,
    sortOrder: row.sortOrder,
    modifierGroupIds: row.modifierGroups.map((link) => link.modifierGroupId),
  };
}

function toModifier(row: ModifierRow): Modifier {
  return {
    id: row.id,
    groupId: row.groupId,
    name: localizedTextSchema.parse(row.name),
    priceDelta: row.priceDelta,
    available: row.available,
    sortOrder: row.sortOrder,
  };
}

function toGroup(row: GroupRow): ModifierGroup {
  return {
    id: row.id,
    name: localizedTextSchema.parse(row.name),
    minSelect: row.minSelect,
    maxSelect: row.maxSelect,
    sortOrder: row.sortOrder,
    modifiers: row.modifiers.map(toModifier),
  };
}

/** `undefined` leaves the column untouched; `null` clears it. */
function nullableJson(
  value: CreateMenuItemInput['description'],
): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined;
  return value === null ? Prisma.DbNull : value;
}

function itemColumns(data: UpdateMenuItemInput) {
  return {
    categoryId: data.categoryId,
    name: data.name,
    description: nullableJson(data.description),
    price: data.price,
    imageUrl: data.imageUrl,
    tags: data.tags,
    allergens: data.allergens,
    available: data.available,
    visible: data.visible,
    prepStation: data.prepStation,
    sortOrder: data.sortOrder,
  };
}

function modifierGroupLinks(ids: readonly string[]) {
  return ids.map((modifierGroupId, sortOrder) => ({ modifierGroupId, sortOrder }));
}

// ─── Repository ───────────────────────────────────────────────────────────

const byDisplayOrder = [{ sortOrder: 'asc' }, { createdAt: 'asc' }] as const satisfies {
  sortOrder?: 'asc';
  createdAt?: 'asc';
}[];

export function createMenuRepository(prisma: PrismaClient): MenuRepository {
  return {
    async loadMenu() {
      const [categories, items, groups] = await Promise.all([
        prisma.category.findMany({ orderBy: byDisplayOrder }),
        prisma.menuItem.findMany({ orderBy: byDisplayOrder, include: itemInclude }),
        prisma.modifierGroup.findMany({ orderBy: byDisplayOrder, include: groupInclude }),
      ]);
      return {
        categories: categories.map(toCategory),
        items: items.map(toItem),
        modifierGroups: groups.map(toGroup),
      };
    },

    async findCategory(id) {
      const row = await prisma.category.findUnique({ where: { id } });
      return row ? toCategory(row) : null;
    },
    countItemsInCategory: (id) => prisma.menuItem.count({ where: { categoryId: id } }),
    async createCategory(data) {
      return toCategory(await prisma.category.create({ data }));
    },
    async updateCategory(id, data) {
      return toCategory(await prisma.category.update({ where: { id }, data }));
    },
    async deleteCategory(id) {
      await prisma.category.delete({ where: { id } });
    },

    async findItem(id) {
      const row = await prisma.menuItem.findUnique({ where: { id }, include: itemInclude });
      return row ? toItem(row) : null;
    },
    async createItem(data) {
      const { categoryId, ...columns } = itemColumns(data);
      const row = await prisma.menuItem.create({
        data: {
          ...columns,
          name: data.name,
          price: data.price,
          category: { connect: { id: categoryId } },
          modifierGroups: { create: modifierGroupLinks(data.modifierGroupIds ?? []) },
        },
        include: itemInclude,
      });
      return toItem(row);
    },
    async updateItem(id, data, audit) {
      const row = await prisma.$transaction(async (tx) => {
        if (data.modifierGroupIds) {
          await tx.menuItemModifierGroup.deleteMany({ where: { menuItemId: id } });
          await tx.menuItemModifierGroup.createMany({
            data: modifierGroupLinks(data.modifierGroupIds).map((link) => ({
              ...link,
              menuItemId: id,
            })),
          });
        }
        if (audit) await tx.auditLog.create({ data: audit });
        return tx.menuItem.update({ where: { id }, data: itemColumns(data), include: itemInclude });
      });
      return toItem(row);
    },
    async deleteItem(id) {
      await prisma.menuItem.delete({ where: { id } });
    },

    async findModifierGroup(id) {
      const row = await prisma.modifierGroup.findUnique({ where: { id }, include: groupInclude });
      return row ? toGroup(row) : null;
    },
    async findExistingModifierGroupIds(ids) {
      const rows = await prisma.modifierGroup.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true },
      });
      return rows.map((row) => row.id);
    },
    async createModifierGroup(data) {
      return toGroup(await prisma.modifierGroup.create({ data, include: groupInclude }));
    },
    async updateModifierGroup(id, data) {
      return toGroup(
        await prisma.modifierGroup.update({ where: { id }, data, include: groupInclude }),
      );
    },
    async deleteModifierGroup(id) {
      await prisma.modifierGroup.delete({ where: { id } });
    },

    async findModifier(id) {
      const row = await prisma.modifier.findUnique({ where: { id } });
      return row ? toModifier(row) : null;
    },
    async createModifier(groupId, data) {
      return toModifier(await prisma.modifier.create({ data: { ...data, groupId } }));
    },
    async updateModifier(id, data, audit) {
      const row = await prisma.$transaction(async (tx) => {
        if (audit) await tx.auditLog.create({ data: audit });
        return tx.modifier.update({ where: { id }, data });
      });
      return toModifier(row);
    },
    async deleteModifier(id) {
      await prisma.modifier.delete({ where: { id } });
    },
  };
}
