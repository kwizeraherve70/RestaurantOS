import { Prisma } from '@resto/db';
import type { PrismaClient } from '@resto/db';
import type { Role } from '@resto/shared';

export interface ManagedStaffRecord {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  active: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  assignedTables: number;
}

export interface StaffAuditEntry {
  actorId: string;
  action: string;
  before: Prisma.InputJsonValue | null;
  after: Prisma.InputJsonValue | null;
}

export interface StaffColumns {
  name?: string;
  email?: string;
  phone?: string | null;
  role?: Role;
  active?: boolean;
}

/** Thrown when the email already belongs to another account. */
export class DuplicateEmailError extends Error {
  constructor() {
    super('Email already in use');
    this.name = 'DuplicateEmailError';
  }
}

export interface StaffRepository {
  /** Every account, active first, then by name. */
  list(): Promise<ManagedStaffRecord[]>;
  findById(id: string): Promise<ManagedStaffRecord | null>;
  findIdByEmail(email: string): Promise<string | null>;
  create(
    data: Required<Omit<StaffColumns, 'active'>> & { passwordHash: string },
    audit: Omit<StaffAuditEntry, 'before'>,
  ): Promise<ManagedStaffRecord>;
  update(id: string, data: StaffColumns, audit: StaffAuditEntry): Promise<ManagedStaffRecord>;
  setPassword(id: string, passwordHash: string, at: Date, audit: StaffAuditEntry): Promise<void>;
}

const staffSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  active: true,
  lastLoginAt: true,
  createdAt: true,
  _count: { select: { assignedTables: true } },
} as const satisfies Prisma.UserSelect;

type StaffRow = Prisma.UserGetPayload<{ select: typeof staffSelect }>;

function toRecord({ _count, ...row }: StaffRow): ManagedStaffRecord {
  return { ...row, assignedTables: _count.assignedTables };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const auditData = (id: string, audit: StaffAuditEntry) => ({
  actorId: audit.actorId,
  action: audit.action,
  entityType: 'User',
  entityId: id,
  before: audit.before ?? Prisma.DbNull,
  after: audit.after ?? Prisma.DbNull,
});

export function createStaffRepository(prisma: PrismaClient): StaffRepository {
  return {
    async list() {
      const rows = await prisma.user.findMany({
        select: staffSelect,
        orderBy: [{ active: 'desc' }, { name: 'asc' }],
      });
      return rows.map(toRecord);
    },

    async findById(id) {
      const row = await prisma.user.findUnique({ where: { id }, select: staffSelect });
      return row ? toRecord(row) : null;
    },

    async findIdByEmail(email) {
      const row = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      return row?.id ?? null;
    },

    async create(data, audit) {
      try {
        return await prisma.$transaction(async (tx) => {
          const row = await tx.user.create({ data, select: staffSelect });
          await tx.auditLog.create({ data: auditData(row.id, { ...audit, before: null }) });
          return toRecord(row);
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateEmailError();
        throw error;
      }
    },

    async update(id, data, audit) {
      try {
        return await prisma.$transaction(async (tx) => {
          const row = await tx.user.update({ where: { id }, data, select: staffSelect });
          await tx.auditLog.create({ data: auditData(id, audit) });
          return toRecord(row);
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateEmailError();
        throw error;
      }
    },

    async setPassword(id, passwordHash, at, audit) {
      await prisma.$transaction([
        prisma.user.update({ where: { id }, data: { passwordHash, passwordChangedAt: at } }),
        prisma.auditLog.create({ data: auditData(id, audit) }),
      ]);
    },
  };
}
