import { z } from 'zod';

import { ROLES } from '../enums/role';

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
