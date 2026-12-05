import type { Prisma, PrismaClient } from '@resto/db';

export interface TableSessionRecord {
  id: string;
  tableId: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: Date;
}

export interface TableRecord {
  id: string;
  label: string;
  zone: string | null;
  seats: number | null;
  active: boolean;
  qrToken: string;
  assignedWaiter: { id: string; name: string } | null;
  openSession: { id: string; openedAt: Date } | null;
}

export interface TableColumns {
  label?: string;
  zone?: string | null;
  seats?: number | null;
  active?: boolean;
  assignedWaiterId?: string | null;
}

export interface TableAuditEntry {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
}

export interface TablesRepository {
  list(): Promise<TableRecord[]>;
  findById(id: string): Promise<TableRecord | null>;
  findByLabel(label: string): Promise<TableRecord | null>;
  findByQrToken(qrToken: string): Promise<TableRecord | null>;
  create(data: TableColumns & { label: string; qrToken: string }): Promise<TableRecord>;
  update(id: string, data: TableColumns): Promise<TableRecord>;
  /** Replaces the QR token and records who did it, in one transaction. */
  rotateQrToken(id: string, qrToken: string, audit: TableAuditEntry): Promise<TableRecord>;
  /** True once the table has any session, order or assistance request. */
  hasHistory(id: string): Promise<boolean>;
  delete(id: string): Promise<void>;
  /** Clears the waiter from every table they are assigned to; returns how many. */
  unassignWaiter(userId: string): Promise<number>;

  /**
   * Returns the table's open session, opening one if there is none. Serialised per table with
   * a row lock, so guests scanning at the same moment always share one session.
   */
  openOrJoinSession(tableId: string): Promise<TableSessionRecord>;
  findSession(id: string): Promise<TableSessionRecord | null>;
  /** Closes the session if it is still open; returns whether it was. */
  closeSession(id: string, at: Date): Promise<boolean>;
}

const tableInclude = {
  assignedWaiter: { select: { id: true, name: true } },
  sessions: {
    where: { status: 'OPEN' },
    orderBy: { openedAt: 'desc' },
    take: 1,
    select: { id: true, openedAt: true },
  },
} as const satisfies Prisma.TableInclude;

type TableRow = Prisma.TableGetPayload<{ include: typeof tableInclude }>;

function toTable(row: TableRow): TableRecord {
  return {
    id: row.id,
    label: row.label,
    zone: row.zone,
    seats: row.seats,
    active: row.active,
    qrToken: row.qrToken,
    assignedWaiter: row.assignedWaiter,
    openSession: row.sessions[0] ?? null,
  };
}

const sessionSelect = {
  id: true,
  tableId: true,
  status: true,
  openedAt: true,
} as const satisfies Prisma.TableSessionSelect;

export function createTablesRepository(prisma: PrismaClient): TablesRepository {
  const findOne = async (where: Prisma.TableWhereUniqueInput) => {
    const row = await prisma.table.findUnique({ where, include: tableInclude });
    return row ? toTable(row) : null;
  };

  return {
    async list() {
      const rows = await prisma.table.findMany({
        include: tableInclude,
        orderBy: [{ zone: 'asc' }, { label: 'asc' }],
      });
      return rows.map(toTable);
    },
    findById: (id) => findOne({ id }),
    findByLabel: (label) => findOne({ label }),
    findByQrToken: (qrToken) => findOne({ qrToken }),

    async create(data) {
      return toTable(await prisma.table.create({ data, include: tableInclude }));
    },
    async update(id, data) {
      return toTable(await prisma.table.update({ where: { id }, data, include: tableInclude }));
    },
    async rotateQrToken(id, qrToken, audit) {
      const row = await prisma.$transaction(async (tx) => {
        await tx.auditLog.create({ data: audit });
        return tx.table.update({ where: { id }, data: { qrToken }, include: tableInclude });
      });
      return toTable(row);
    },
    async hasHistory(id) {
      const counts = await prisma.table.findUnique({
        where: { id },
        select: {
          _count: { select: { sessions: true, orders: true, assistanceRequests: true } },
        },
      });
      if (!counts) return false;
      const { sessions, orders, assistanceRequests } = counts._count;
      return sessions + orders + assistanceRequests > 0;
    },
    async delete(id) {
      await prisma.table.delete({ where: { id } });
    },
    async unassignWaiter(userId) {
      const { count } = await prisma.table.updateMany({
        where: { assignedWaiterId: userId },
        data: { assignedWaiterId: null },
      });
      return count;
    },

    openOrJoinSession(tableId) {
      return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM tables WHERE id = ${tableId} FOR UPDATE`;
        const existing = await tx.tableSession.findFirst({
          where: { tableId, status: 'OPEN' },
          orderBy: { openedAt: 'desc' },
          select: sessionSelect,
        });
        return existing ?? tx.tableSession.create({ data: { tableId }, select: sessionSelect });
      });
    },
    findSession: (id) => prisma.tableSession.findUnique({ where: { id }, select: sessionSelect }),
    async closeSession(id, at) {
      const { count } = await prisma.tableSession.updateMany({
        where: { id, status: 'OPEN' },
        data: { status: 'CLOSED', closedAt: at },
      });
      return count > 0;
    },
  };
}
