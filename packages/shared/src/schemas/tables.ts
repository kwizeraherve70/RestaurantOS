import { z } from 'zod';

const idSchema = z.string().trim().min(1).max(64);
const labelSchema = z.string().trim().min(1).max(40);
const zoneSchema = z.string().trim().min(1).max(40);
const seatsSchema = z.number().int().min(1).max(100);

// ─── Responses ────────────────────────────────────────────────────────────

export const tableSessionSummarySchema = z.object({
  id: z.string(),
  /** ISO 8601. */
  openedAt: z.string(),
});

export type TableSessionSummary = z.infer<typeof tableSessionSummarySchema>;

/** A table as waiters see it. Never includes the QR token. */
export const staffTableSchema = z.object({
  id: z.string(),
  label: z.string(),
  zone: z.string().nullable(),
  seats: z.number().int().nullable(),
  active: z.boolean(),
  assignedWaiter: z.object({ id: z.string(), name: z.string() }).nullable(),
  openSession: tableSessionSummarySchema.nullable(),
});

export type StaffTable = z.infer<typeof staffTableSchema>;

/** A table as managers see it, with the QR token to print. */
export const managedTableSchema = staffTableSchema.extend({
  qrToken: z.string(),
});

export type ManagedTable = z.infer<typeof managedTableSchema>;

export const staffTableListResponseSchema = z.object({
  tables: z.array(staffTableSchema),
});

export type StaffTableListResponse = z.infer<typeof staffTableListResponseSchema>;

export const managedTableListResponseSchema = z.object({
  tables: z.array(managedTableSchema),
});

export type ManagedTableListResponse = z.infer<typeof managedTableListResponseSchema>;

/** What a guest who scanned the QR code learns about the table. */
export const guestTableSchema = z.object({
  id: z.string(),
  label: z.string(),
  zone: z.string().nullable(),
});

export type GuestTable = z.infer<typeof guestTableSchema>;

export const guestSessionResponseSchema = z.object({
  table: guestTableSchema,
  session: tableSessionSummarySchema,
});

export type GuestSessionResponse = z.infer<typeof guestSessionResponseSchema>;

// ─── Inputs ───────────────────────────────────────────────────────────────

export const createTableInputSchema = z.object({
  label: labelSchema,
  zone: zoneSchema.nullable().optional(),
  seats: seatsSchema.nullable().optional(),
  /** Must be an active staff member with the `waiter` role. */
  assignedWaiterId: idSchema.nullable().optional(),
});

export type CreateTableInput = z.infer<typeof createTableInputSchema>;

export const updateTableInputSchema = createTableInputSchema.partial().extend({
  /** Inactive tables keep their history but their QR code stops working. */
  active: z.boolean().optional(),
});

export type UpdateTableInput = z.infer<typeof updateTableInputSchema>;

/** QR tokens are 24 url-safe characters; anything else is rejected before a DB lookup. */
export const qrTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Invalid table code');
