import { randomBytes } from 'node:crypto';

import { API_ERROR_CODES } from '@resto/shared';
import type {
  CreateTableInput,
  GuestSessionResponse,
  GuestTable,
  ManagedTable,
  StaffTable,
  StaffUser,
  UpdateTableInput,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { GuestClaims } from '@/modules/auth/auth.service';

import type { TableRecord, TableSessionRecord, TablesRepository } from './tables.repository';

/** The slice of the auth service this module needs. */
export interface StaffLookup {
  findActiveStaff(id: string): Promise<StaffUser | null>;
}

/** The slice of the orders service this module needs. */
export interface UnfinishedOrdersCheck {
  countUnfinishedForSession(tableSessionId: string): Promise<number>;
}

export interface TablesServiceOptions {
  repository: TablesRepository;
  staff: StaffLookup;
  orders: UnfinishedOrdersCheck;
  /** Injected for tests; defaults to 18 random bytes as base64url (24 characters). */
  generateQrToken?: () => string;
  now?: () => Date;
}

export interface TablesService {
  listForStaff(): Promise<StaffTable[]>;
  listManaged(): Promise<ManagedTable[]>;
  create(input: CreateTableInput): Promise<ManagedTable>;
  update(id: string, input: UpdateTableInput): Promise<ManagedTable>;
  rotateQrToken(id: string, actorId: string): Promise<ManagedTable>;
  delete(id: string): Promise<void>;
  closeSession(tableId: string): Promise<void>;
  /** Takes a waiter off all their tables (deactivated, or given another role). */
  releaseWaiter(userId: string): Promise<number>;

  /** Public lookup behind the QR code; inactive tables look the same as unknown ones. */
  getGuestTable(qrToken: string): Promise<GuestTable>;
  /** Joins the table's open session (or opens one) for a guest who scanned the QR code. */
  joinSession(qrToken: string): Promise<GuestSessionResponse>;
  /** Confirms a guest token still points at an open session on an active table. */
  resolveGuestSession(claims: GuestClaims): Promise<GuestSessionResponse>;
}

function toStaffTable(record: TableRecord): StaffTable {
  return {
    id: record.id,
    label: record.label,
    zone: record.zone,
    seats: record.seats,
    active: record.active,
    assignedWaiter: record.assignedWaiter,
    openSession: record.openSession
      ? { id: record.openSession.id, openedAt: record.openSession.openedAt.toISOString() }
      : null,
  };
}

function toManagedTable(record: TableRecord): ManagedTable {
  return { ...toStaffTable(record), qrToken: record.qrToken };
}

function toGuestTable(record: TableRecord): GuestTable {
  return { id: record.id, label: record.label, zone: record.zone };
}

function toGuestSession(table: TableRecord, session: TableSessionRecord): GuestSessionResponse {
  return {
    table: toGuestTable(table),
    session: { id: session.id, openedAt: session.openedAt.toISOString() },
  };
}

const defaultQrToken = () => randomBytes(18).toString('base64url');

export function createTablesService(options: TablesServiceOptions): TablesService {
  const { repository, staff, orders } = options;
  const generateQrToken = options.generateQrToken ?? defaultQrToken;
  const now = options.now ?? (() => new Date());

  const unknownTable = () => AppError.notFound('Table not found');
  const sessionEnded = () =>
    AppError.unauthenticated('This table session has ended. Scan the table code again.');

  async function requireTable(id: string): Promise<TableRecord> {
    const table = await repository.findById(id);
    if (!table) throw unknownTable();
    return table;
  }

  async function requireActiveTableByToken(qrToken: string): Promise<TableRecord> {
    const table = await repository.findByQrToken(qrToken);
    if (!table?.active) throw unknownTable();
    return table;
  }

  async function assertLabelFree(label: string, exceptId?: string): Promise<void> {
    const existing = await repository.findByLabel(label);
    if (existing && existing.id !== exceptId) {
      throw new AppError(API_ERROR_CODES.conflict, 409, `A table named ${label} already exists`);
    }
  }

  async function assertWaiter(id: string | null | undefined): Promise<void> {
    if (!id) return;
    const member = await staff.findActiveStaff(id);
    if (member?.role !== 'waiter') {
      throw new AppError(API_ERROR_CODES.validation, 400, 'Assign an active waiter');
    }
  }

  return {
    async listForStaff() {
      return (await repository.list()).map(toStaffTable);
    },
    async listManaged() {
      return (await repository.list()).map(toManagedTable);
    },

    async create(input) {
      await assertLabelFree(input.label);
      await assertWaiter(input.assignedWaiterId);
      return toManagedTable(
        await repository.create({ ...input, label: input.label, qrToken: generateQrToken() }),
      );
    },

    async update(id, input) {
      await requireTable(id);
      if (input.label !== undefined) await assertLabelFree(input.label, id);
      await assertWaiter(input.assignedWaiterId);
      return toManagedTable(await repository.update(id, input));
    },

    async rotateQrToken(id, actorId) {
      await requireTable(id);
      // Printed codes for this table stop working; guests already seated keep their session.
      const updated = await repository.rotateQrToken(id, generateQrToken(), {
        actorId,
        action: 'table.qr_rotated',
        entityType: 'Table',
        entityId: id,
      });
      return toManagedTable(updated);
    },

    releaseWaiter: (userId) => repository.unassignWaiter(userId),

    async delete(id) {
      await requireTable(id);
      if (await repository.hasHistory(id)) {
        throw new AppError(
          API_ERROR_CODES.conflict,
          409,
          'This table has order history. Deactivate it instead.',
        );
      }
      await repository.delete(id);
    },

    async closeSession(tableId) {
      const table = await requireTable(tableId);
      if (table.openSession) {
        const unfinished = await orders.countUnfinishedForSession(table.openSession.id);
        if (unfinished > 0) {
          throw new AppError(
            API_ERROR_CODES.conflict,
            409,
            `This table still has ${unfinished} unfinished order(s). Complete or cancel them first.`,
            { unfinishedOrders: unfinished },
          );
        }
      }
      const closed = table.openSession
        ? await repository.closeSession(table.openSession.id, now())
        : false;
      if (!closed) {
        throw new AppError(API_ERROR_CODES.conflict, 409, 'This table has no open session');
      }
    },

    async getGuestTable(qrToken) {
      return toGuestTable(await requireActiveTableByToken(qrToken));
    },

    async joinSession(qrToken) {
      const table = await requireActiveTableByToken(qrToken);
      const session = await repository.openOrJoinSession(table.id);
      return toGuestSession(table, session);
    },

    async resolveGuestSession({ tableSessionId, tableId }) {
      const session = await repository.findSession(tableSessionId);
      if (!session || session.status !== 'OPEN' || session.tableId !== tableId) {
        throw sessionEnded();
      }
      const table = await repository.findById(tableId);
      if (!table?.active) throw sessionEnded();
      return toGuestSession(table, session);
    },
  };
}
