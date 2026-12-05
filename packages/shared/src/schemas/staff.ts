import { z } from 'zod';

import { ROLES } from '../enums/role';
import type { Role } from '../enums/role';

/** Staff member as shown in pickers (e.g. assigning a waiter to a table). */
export const staffMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
});

export type StaffMember = z.infer<typeof staffMemberSchema>;

export const staffListResponseSchema = z.object({
  staff: z.array(staffMemberSchema),
});

export type StaffListResponse = z.infer<typeof staffListResponseSchema>;

export const listStaffQuerySchema = z.object({
  role: z.enum(ROLES).optional(),
});

export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;

// ─── Staff management (admin) ─────────────────────────────────────────────

export const PASSWORD_MIN_LENGTH = 10;

/**
 * Roles whose accounts someone may manage and hand out: owners everyone, managers only
 * kitchen and waiter accounts. Enforced by the API; the admin screen uses it to hide actions.
 */
export function manageableRoles(actorRole: Role): readonly Role[] {
  if (actorRole === 'owner') return ROLES;
  if (actorRole === 'manager') return ['kitchen', 'waiter'];
  return [];
}

/** A staff account as managers see it in the staff screen. Never includes the password hash. */
export const managedStaffSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: z.enum(ROLES),
  active: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
  /** Tables this person is the assigned waiter of. */
  assignedTables: z.number().int(),
});

export type ManagedStaff = z.infer<typeof managedStaffSchema>;

export const managedStaffListResponseSchema = z.object({
  staff: z.array(managedStaffSchema),
});

export type ManagedStaffListResponse = z.infer<typeof managedStaffListResponseSchema>;

const staffNameSchema = z.string().trim().min(1).max(80);
const staffEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(160));
const staffPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value) => (value.length > 0 ? value : null))
  .nullable();
export const staffPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(200);

export const createStaffInputSchema = z.object({
  name: staffNameSchema,
  email: staffEmailSchema,
  phone: staffPhoneSchema.optional(),
  role: z.enum(ROLES),
  /** First password, given to the person by the manager; they sign in with it. */
  password: staffPasswordSchema,
});

export type CreateStaffInput = z.infer<typeof createStaffInputSchema>;

export const updateStaffInputSchema = z
  .object({
    name: staffNameSchema,
    email: staffEmailSchema,
    phone: staffPhoneSchema,
    role: z.enum(ROLES),
    active: z.boolean(),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, 'Nothing to update');

export type UpdateStaffInput = z.infer<typeof updateStaffInputSchema>;

export const resetStaffPasswordInputSchema = z.object({
  password: staffPasswordSchema,
});

export type ResetStaffPasswordInput = z.infer<typeof resetStaffPasswordInputSchema>;
