import type { PrismaClient } from '@resto/db';
import type { Role } from '@resto/shared';

export interface AuthUserRecord {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  passwordHash: string;
}

export interface AuthRepository {
  findByEmail(email: string): Promise<AuthUserRecord | null>;
  findById(id: string): Promise<AuthUserRecord | null>;
  recordLogin(id: string, at: Date): Promise<void>;
}

const authUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  passwordHash: true,
} as const;

export function createAuthRepository(prisma: PrismaClient): AuthRepository {
  return {
    findByEmail: (email) => prisma.user.findUnique({ where: { email }, select: authUserSelect }),
    findById: (id) => prisma.user.findUnique({ where: { id }, select: authUserSelect }),
    async recordLogin(id, at) {
      await prisma.user.update({ where: { id }, data: { lastLoginAt: at } });
    },
  };
}
