import type { PrismaClient } from '@resto/db';
import type { Role } from '@resto/shared';

export interface AuthUserRecord {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  passwordHash: string;
  /** Sessions issued before this moment are no longer accepted. */
  passwordChangedAt: Date | null;
}

export interface AuthRepository {
  findByEmail(email: string): Promise<AuthUserRecord | null>;
  findById(id: string): Promise<AuthUserRecord | null>;
  recordLogin(id: string, at: Date): Promise<void>;
  /** Active staff, optionally of one role, by name. */
  listActive(role?: Role): Promise<{ id: string; name: string; role: Role }[]>;
}

const authUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  passwordHash: true,
  passwordChangedAt: true,
} as const;

export function createAuthRepository(prisma: PrismaClient): AuthRepository {
  return {
    findByEmail: (email) => prisma.user.findUnique({ where: { email }, select: authUserSelect }),
    findById: (id) => prisma.user.findUnique({ where: { id }, select: authUserSelect }),
    async recordLogin(id, at) {
      await prisma.user.update({ where: { id }, data: { lastLoginAt: at } });
    },
    listActive: (role) =>
      prisma.user.findMany({
        where: { active: true, ...(role ? { role } : {}) },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
      }),
  };
}
