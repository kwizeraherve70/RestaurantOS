/** Staff roles. Values match the Prisma `Role` enum. */
export const ROLES = ['owner', 'manager', 'kitchen', 'waiter'] as const;

export type Role = (typeof ROLES)[number];
