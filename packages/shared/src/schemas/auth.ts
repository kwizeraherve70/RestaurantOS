import { z } from 'zod';

import { ROLES } from '../enums/role';

export const loginRequestSchema = z.object({
  // Trim before validating: phone keyboards often append a space after autocomplete.
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(200),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const staffUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(ROLES),
});

export type StaffUser = z.infer<typeof staffUserSchema>;

export const authSessionResponseSchema = z.object({
  user: staffUserSchema,
});

export type AuthSessionResponse = z.infer<typeof authSessionResponseSchema>;
