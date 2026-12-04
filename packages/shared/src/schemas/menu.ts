import { z } from 'zod';

import { localizedTextSchema } from './localized-text';

// ─── Building blocks ──────────────────────────────────────────────────────

/** Upper bound for any menu price, in the smallest currency unit (guards against typos). */
export const MAX_MENU_PRICE = 10_000_000;

const priceSchema = z.number().int().min(0).max(MAX_MENU_PRICE);
const priceDeltaSchema = z.number().int().min(-MAX_MENU_PRICE).max(MAX_MENU_PRICE);
const sortOrderSchema = z.number().int().min(0).max(10_000);
const idSchema = z.string().trim().min(1).max(64);
/** Free-form labels such as `vegan` or `gluten`; normalised to lowercase. */
const labelSchema = z.string().trim().toLowerCase().min(1).max(40);
const labelListSchema = z
  .array(labelSchema)
  .max(20)
  .transform((labels) => [...new Set(labels)]);
const prepStationSchema = z.string().trim().toLowerCase().min(1).max(40);
const imageUrlSchema = z.url({ protocol: /^https?$/ }).max(2000);

// ─── Responses ────────────────────────────────────────────────────────────

export const modifierSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  name: localizedTextSchema,
  priceDelta: z.number().int(),
  available: z.boolean(),
  sortOrder: z.number().int(),
});

export type Modifier = z.infer<typeof modifierSchema>;

export const modifierGroupSchema = z.object({
  id: z.string(),
  name: localizedTextSchema,
  minSelect: z.number().int(),
  maxSelect: z.number().int(),
  sortOrder: z.number().int(),
  modifiers: z.array(modifierSchema),
});

export type ModifierGroup = z.infer<typeof modifierGroupSchema>;

export const menuItemSchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  name: localizedTextSchema,
  description: localizedTextSchema.nullable(),
  price: z.number().int(),
  imageUrl: z.string().nullable(),
  tags: z.array(z.string()),
  allergens: z.array(z.string()),
  available: z.boolean(),
  visible: z.boolean(),
  prepStation: z.string().nullable(),
  sortOrder: z.number().int(),
  /** Attached modifier groups, in display order. */
  modifierGroupIds: z.array(z.string()),
});

export type MenuItem = z.infer<typeof menuItemSchema>;

export const categorySchema = z.object({
  id: z.string(),
  name: localizedTextSchema,
  sortOrder: z.number().int(),
  visible: z.boolean(),
});

export type Category = z.infer<typeof categorySchema>;

export const menuCategorySchema = categorySchema.extend({
  items: z.array(menuItemSchema),
});

export type MenuCategory = z.infer<typeof menuCategorySchema>;

/**
 * The whole menu in one payload. The customer view holds only visible categories and items
 * (unavailable items stay listed as sold out); the manage view holds everything.
 */
export const menuResponseSchema = z.object({
  currency: z.string(),
  categories: z.array(menuCategorySchema),
  modifierGroups: z.array(modifierGroupSchema),
});

export type MenuResponse = z.infer<typeof menuResponseSchema>;

// ─── Inputs ───────────────────────────────────────────────────────────────

export const createCategoryInputSchema = z.object({
  name: localizedTextSchema,
  sortOrder: sortOrderSchema.optional(),
  visible: z.boolean().optional(),
});

export type CreateCategoryInput = z.infer<typeof createCategoryInputSchema>;

export const updateCategoryInputSchema = createCategoryInputSchema.partial();

export type UpdateCategoryInput = z.infer<typeof updateCategoryInputSchema>;

export const createMenuItemInputSchema = z.object({
  categoryId: idSchema,
  name: localizedTextSchema,
  description: localizedTextSchema.nullable().optional(),
  price: priceSchema,
  imageUrl: imageUrlSchema.nullable().optional(),
  tags: labelListSchema.optional(),
  allergens: labelListSchema.optional(),
  available: z.boolean().optional(),
  visible: z.boolean().optional(),
  prepStation: prepStationSchema.nullable().optional(),
  sortOrder: sortOrderSchema.optional(),
  /** Replaces the attached modifier groups; order = display order. */
  modifierGroupIds: z
    .array(idSchema)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, 'Modifier groups must be unique')
    .optional(),
});

export type CreateMenuItemInput = z.infer<typeof createMenuItemInputSchema>;

export const updateMenuItemInputSchema = createMenuItemInputSchema.partial();

export type UpdateMenuItemInput = z.infer<typeof updateMenuItemInputSchema>;

const selectionBoundsSchema = z.number().int().min(0).max(50);

export const createModifierGroupInputSchema = z
  .object({
    name: localizedTextSchema,
    minSelect: selectionBoundsSchema,
    maxSelect: selectionBoundsSchema.min(1),
    sortOrder: sortOrderSchema.optional(),
  })
  .refine((group) => group.minSelect <= group.maxSelect, {
    message: 'minSelect cannot exceed maxSelect',
    path: ['minSelect'],
  });

export type CreateModifierGroupInput = z.infer<typeof createModifierGroupInputSchema>;

/** Bounds are re-checked against the stored group by the service. */
export const updateModifierGroupInputSchema = z.object({
  name: localizedTextSchema.optional(),
  minSelect: selectionBoundsSchema.optional(),
  maxSelect: selectionBoundsSchema.min(1).optional(),
  sortOrder: sortOrderSchema.optional(),
});

export type UpdateModifierGroupInput = z.infer<typeof updateModifierGroupInputSchema>;

export const createModifierInputSchema = z.object({
  name: localizedTextSchema,
  priceDelta: priceDeltaSchema.optional(),
  available: z.boolean().optional(),
  sortOrder: sortOrderSchema.optional(),
});

export type CreateModifierInput = z.infer<typeof createModifierInputSchema>;

export const updateModifierInputSchema = createModifierInputSchema.partial();

export type UpdateModifierInput = z.infer<typeof updateModifierInputSchema>;

/** Used by the kitchen to mark an item or option sold out, and back. */
export const setAvailabilityInputSchema = z.object({
  available: z.boolean(),
});

export type SetAvailabilityInput = z.infer<typeof setAvailabilityInputSchema>;

// ─── Realtime ─────────────────────────────────────────────────────────────

export const menuAvailabilityChangedPayloadSchema = z.object({
  kind: z.enum(['item', 'modifier']),
  id: z.string(),
  available: z.boolean(),
});

export type MenuAvailabilityChangedPayload = z.infer<typeof menuAvailabilityChangedPayloadSchema>;
