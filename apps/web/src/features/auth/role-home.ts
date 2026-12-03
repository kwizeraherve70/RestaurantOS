import type { Role } from '@resto/shared';

/** Where each role lands after sign-in. */
export const ROLE_HOME: Record<Role, '/admin' | '/kitchen' | '/waiter'> = {
  owner: '/admin',
  manager: '/admin',
  kitchen: '/kitchen',
  waiter: '/waiter',
};
