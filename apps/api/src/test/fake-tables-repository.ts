import type {
  TableAuditEntry,
  TableColumns,
  TableRecord,
  TableSessionRecord,
  TablesRepository,
} from '@/modules/tables/tables.repository';

interface StoredTable {
  id: string;
  label: string;
  zone: string | null;
  seats: number | null;
  active: boolean;
  qrToken: string;
  assignedWaiterId: string | null;
  /** Orders or assistance requests (not modelled here) that block deletion. */
  hasOrders: boolean;
}

export interface FakeTablesState {
  tables: Map<string, StoredTable>;
  sessions: Map<string, TableSessionRecord & { closedAt: Date | null }>;
  audit: TableAuditEntry[];
  /** Staff names by id, for `assignedWaiter`. */
  staffNames: Map<string, string>;
}

export const FAKE_QR = {
  t1: 'qr-token-table-one-000001',
  t2: 'qr-token-table-two-000002',
  inactive: 'qr-token-table-off-000003',
} as const;

export function seedFakeTables(staffNames: Map<string, string>): FakeTablesState {
  const base = { zone: 'Inside', seats: 4, active: true, assignedWaiterId: null, hasOrders: false };
  const tables: StoredTable[] = [
    { ...base, id: 'table_1', label: 'T1', qrToken: FAKE_QR.t1, assignedWaiterId: 'user_waiter' },
    { ...base, id: 'table_2', label: 'T2', qrToken: FAKE_QR.t2, zone: 'Terrace', hasOrders: true },
    { ...base, id: 'table_off', label: 'T9', qrToken: FAKE_QR.inactive, active: false },
  ];
  return {
    tables: new Map(tables.map((table) => [table.id, table])),
    sessions: new Map(),
    audit: [],
    staffNames,
  };
}

/** In-memory `TablesRepository` mirroring the Prisma one. */
export function createFakeTablesRepository(state: FakeTablesState) {
  let counter = 0;
  let clock = Date.parse('2026-12-03T12:00:00Z');
  const nextId = (prefix: string) => `${prefix}_new_${++counter}`;

  const openSessionOf = (tableId: string) =>
    [...state.sessions.values()].find(
      (session) => session.tableId === tableId && session.status === 'OPEN',
    ) ?? null;

  const toRecord = (table: StoredTable): TableRecord => {
    const open = openSessionOf(table.id);
    const waiterName = table.assignedWaiterId
      ? state.staffNames.get(table.assignedWaiterId)
      : undefined;
    return {
      id: table.id,
      label: table.label,
      zone: table.zone,
      seats: table.seats,
      active: table.active,
      qrToken: table.qrToken,
      assignedWaiter:
        table.assignedWaiterId && waiterName
          ? { id: table.assignedWaiterId, name: waiterName }
          : null,
      openSession: open ? { id: open.id, openedAt: open.openedAt } : null,
    };
  };
  const mustGet = (id: string) => {
    const table = state.tables.get(id);
    if (!table) throw new Error(`Table ${id} not found`);
    return table;
  };
  const apply = (table: StoredTable, data: TableColumns) => {
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) Object.assign(table, { [key]: value });
    }
  };

  const repository: TablesRepository = {
    list: async () =>
      [...state.tables.values()].sort((a, b) => a.label.localeCompare(b.label)).map(toRecord),
    findById: async (id) => {
      const table = state.tables.get(id);
      return table ? toRecord(table) : null;
    },
    findByLabel: async (label) => {
      const table = [...state.tables.values()].find((entry) => entry.label === label);
      return table ? toRecord(table) : null;
    },
    findByQrToken: async (qrToken) => {
      const table = [...state.tables.values()].find((entry) => entry.qrToken === qrToken);
      return table ? toRecord(table) : null;
    },
    async create(data) {
      const table: StoredTable = {
        id: nextId('table'),
        zone: null,
        seats: null,
        active: true,
        assignedWaiterId: null,
        hasOrders: false,
        label: data.label,
        qrToken: data.qrToken,
      };
      apply(table, data);
      state.tables.set(table.id, table);
      return toRecord(table);
    },
    async update(id, data) {
      const table = mustGet(id);
      apply(table, data);
      return toRecord(table);
    },
    async rotateQrToken(id, qrToken, audit) {
      state.audit.push(audit);
      const table = mustGet(id);
      table.qrToken = qrToken;
      return toRecord(table);
    },
    hasHistory: async (id) =>
      Boolean(state.tables.get(id)?.hasOrders) ||
      [...state.sessions.values()].some((session) => session.tableId === id),
    async delete(id) {
      state.tables.delete(id);
    },
    async unassignWaiter(userId) {
      let count = 0;
      for (const table of state.tables.values()) {
        if (table.assignedWaiterId === userId) {
          table.assignedWaiterId = null;
          count += 1;
        }
      }
      return count;
    },

    async openOrJoinSession(tableId) {
      const existing = openSessionOf(tableId);
      if (existing) return existing;
      const session = {
        id: nextId('session'),
        tableId,
        status: 'OPEN' as const,
        openedAt: new Date((clock += 1000)),
        closedAt: null,
      };
      state.sessions.set(session.id, session);
      return session;
    },
    findSession: async (id) => state.sessions.get(id) ?? null,
    async closeSession(id, at) {
      const session = state.sessions.get(id);
      if (session?.status !== 'OPEN') return false;
      session.status = 'CLOSED';
      session.closedAt = at;
      return true;
    },
  };

  return { repository, state };
}
