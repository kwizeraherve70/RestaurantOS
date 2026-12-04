import { API_ERROR_CODES, REALTIME_EVENTS } from '@resto/shared';
import type {
  Category,
  CreateCategoryInput,
  CreateMenuItemInput,
  CreateModifierGroupInput,
  CreateModifierInput,
  MenuAvailabilityChangedPayload,
  MenuItem,
  MenuResponse,
  Modifier,
  ModifierGroup,
  UpdateCategoryInput,
  UpdateMenuItemInput,
  UpdateModifierGroupInput,
  UpdateModifierInput,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { RealtimePublisher } from '@/realtime/publisher';

import type { AuditEntry, MenuRepository, MenuSnapshot } from './menu.repository';

export type MenuView = 'customer' | 'manage';

export interface MenuServiceOptions {
  repository: MenuRepository;
  publisher: RealtimePublisher;
  currency: string;
}

export interface MenuService {
  getMenu(view: MenuView): Promise<MenuResponse>;

  createCategory(input: CreateCategoryInput): Promise<Category>;
  updateCategory(id: string, input: UpdateCategoryInput): Promise<Category>;
  deleteCategory(id: string): Promise<void>;

  createItem(input: CreateMenuItemInput): Promise<MenuItem>;
  updateItem(id: string, input: UpdateMenuItemInput, actorId: string): Promise<MenuItem>;
  deleteItem(id: string): Promise<void>;
  setItemAvailability(id: string, available: boolean): Promise<MenuItem>;

  createModifierGroup(input: CreateModifierGroupInput): Promise<ModifierGroup>;
  updateModifierGroup(id: string, input: UpdateModifierGroupInput): Promise<ModifierGroup>;
  deleteModifierGroup(id: string): Promise<void>;

  createModifier(groupId: string, input: CreateModifierInput): Promise<Modifier>;
  updateModifier(id: string, input: UpdateModifierInput, actorId: string): Promise<Modifier>;
  deleteModifier(id: string): Promise<void>;
  setModifierAvailability(id: string, available: boolean): Promise<Modifier>;
}

function invalid(message: string): AppError {
  return new AppError(API_ERROR_CODES.validation, 400, message);
}

/** Groups items under their categories; the customer view drops hidden categories and items. */
function buildMenu(snapshot: MenuSnapshot, view: MenuView, currency: string): MenuResponse {
  const showAll = view === 'manage';
  const categories = snapshot.categories
    .filter((category) => showAll || category.visible)
    .map((category) => ({
      ...category,
      items: snapshot.items.filter(
        (item) => item.categoryId === category.id && (showAll || item.visible),
      ),
    }));

  // The customer only receives the modifier groups that its visible items use.
  const usedGroupIds = new Set(
    categories.flatMap((category) => category.items.flatMap((item) => item.modifierGroupIds)),
  );
  const modifierGroups = snapshot.modifierGroups.filter(
    (group) => showAll || usedGroupIds.has(group.id),
  );

  return { currency, categories, modifierGroups };
}

export function createMenuService(options: MenuServiceOptions): MenuService {
  const { repository, publisher, currency } = options;

  async function requireCategory(id: string): Promise<Category> {
    const category = await repository.findCategory(id);
    if (!category) throw AppError.notFound('Category not found');
    return category;
  }

  async function requireItem(id: string): Promise<MenuItem> {
    const item = await repository.findItem(id);
    if (!item) throw AppError.notFound('Menu item not found');
    return item;
  }

  async function requireModifierGroup(id: string): Promise<ModifierGroup> {
    const group = await repository.findModifierGroup(id);
    if (!group) throw AppError.notFound('Modifier group not found');
    return group;
  }

  async function requireModifier(id: string): Promise<Modifier> {
    const modifier = await repository.findModifier(id);
    if (!modifier) throw AppError.notFound('Modifier not found');
    return modifier;
  }

  /** References in a body are input errors (400), unlike a missing path resource (404). */
  async function assertReferences(input: UpdateMenuItemInput): Promise<void> {
    if (input.categoryId !== undefined && !(await repository.findCategory(input.categoryId))) {
      throw invalid('Category does not exist');
    }
    if (input.modifierGroupIds && input.modifierGroupIds.length > 0) {
      const existing = new Set(
        await repository.findExistingModifierGroupIds(input.modifierGroupIds),
      );
      const missing = input.modifierGroupIds.filter((id) => !existing.has(id));
      if (missing.length > 0) throw invalid(`Unknown modifier groups: ${missing.join(', ')}`);
    }
  }

  function publishAvailability(payload: MenuAvailabilityChangedPayload): void {
    // Broadcast: guests browsing the menu, kitchen, waiters and admin all need it.
    publisher.publish(REALTIME_EVENTS.menuAvailabilityChanged, payload);
  }

  return {
    async getMenu(view) {
      return buildMenu(await repository.loadMenu(), view, currency);
    },

    createCategory: (input) => repository.createCategory(input),
    async updateCategory(id, input) {
      await requireCategory(id);
      return repository.updateCategory(id, input);
    },
    async deleteCategory(id) {
      await requireCategory(id);
      if ((await repository.countItemsInCategory(id)) > 0) {
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          'Move or delete the items in this category first',
        );
      }
      await repository.deleteCategory(id);
    },

    async createItem(input) {
      await assertReferences(input);
      return repository.createItem(input);
    },
    async updateItem(id, input, actorId) {
      const current = await requireItem(id);
      await assertReferences(input);
      const audit: AuditEntry | null =
        input.price !== undefined && input.price !== current.price
          ? {
              actorId,
              action: 'menu_item.price_changed',
              entityType: 'MenuItem',
              entityId: id,
              before: { price: current.price },
              after: { price: input.price },
            }
          : null;
      const updated = await repository.updateItem(id, input, audit);
      if (updated.available !== current.available) {
        publishAvailability({ kind: 'item', id, available: updated.available });
      }
      return updated;
    },
    async deleteItem(id) {
      await requireItem(id);
      // Past orders keep their name and price snapshots; the link is set to null.
      await repository.deleteItem(id);
    },
    async setItemAvailability(id, available) {
      const current = await requireItem(id);
      if (current.available === available) return current;
      const updated = await repository.updateItem(id, { available }, null);
      publishAvailability({ kind: 'item', id, available });
      return updated;
    },

    createModifierGroup: (input) => repository.createModifierGroup(input),
    async updateModifierGroup(id, input) {
      const current = await requireModifierGroup(id);
      const minSelect = input.minSelect ?? current.minSelect;
      const maxSelect = input.maxSelect ?? current.maxSelect;
      if (minSelect > maxSelect) throw invalid('minSelect cannot exceed maxSelect');
      return repository.updateModifierGroup(id, input);
    },
    async deleteModifierGroup(id) {
      await requireModifierGroup(id);
      // Links to items and the group's modifiers cascade; order snapshots are unaffected.
      await repository.deleteModifierGroup(id);
    },

    async createModifier(groupId, input) {
      await requireModifierGroup(groupId);
      return repository.createModifier(groupId, input);
    },
    async updateModifier(id, input, actorId) {
      const current = await requireModifier(id);
      const audit: AuditEntry | null =
        input.priceDelta !== undefined && input.priceDelta !== current.priceDelta
          ? {
              actorId,
              action: 'modifier.price_changed',
              entityType: 'Modifier',
              entityId: id,
              before: { priceDelta: current.priceDelta },
              after: { priceDelta: input.priceDelta },
            }
          : null;
      const updated = await repository.updateModifier(id, input, audit);
      if (updated.available !== current.available) {
        publishAvailability({ kind: 'modifier', id, available: updated.available });
      }
      return updated;
    },
    async deleteModifier(id) {
      await requireModifier(id);
      await repository.deleteModifier(id);
    },
    async setModifierAvailability(id, available) {
      const current = await requireModifier(id);
      if (current.available === available) return current;
      const updated = await repository.updateModifier(id, { available }, null);
      publishAvailability({ kind: 'modifier', id, available });
      return updated;
    },
  };
}
