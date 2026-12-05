import type { AuthUserRecord } from '@/modules/auth/auth.repository';
import { DuplicateEmailError } from '@/modules/auth/staff.repository';
import type {
  ManagedStaffRecord,
  StaffAuditEntry,
  StaffRepository,
} from '@/modules/auth/staff.repository';

export interface FakeStaffState {
  audit: (StaffAuditEntry & { entityId: string })[];
  phones: Map<string, string | null>;
}

/** In-memory `StaffRepository` over the same user map the fake auth repository reads. */
export function createFakeStaffRepository(
  users: Map<string, AuthUserRecord>,
  assignedTables: (userId: string) => number,
) {
  const state: FakeStaffState = { audit: [], phones: new Map() };
  let counter = 0;
  const createdAt = new Date('2026-12-01T08:00:00Z');

  const toRecord = (user: AuthUserRecord): ManagedStaffRecord => ({
    id: user.id,
    name: user.name,
    email: user.email,
    phone: state.phones.get(user.id) ?? null,
    role: user.role,
    active: user.active,
    lastLoginAt: null,
    createdAt,
    assignedTables: assignedTables(user.id),
  });
  const emailOwner = (email: string) =>
    [...users.values()].find((user) => user.email === email)?.id ?? null;

  const repository: StaffRepository = {
    list: async () =>
      [...users.values()]
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
        .map(toRecord),
    findById: async (id) => {
      const user = users.get(id);
      return user ? toRecord(user) : null;
    },
    findIdByEmail: async (email) => emailOwner(email),
    async create({ phone, ...data }, audit) {
      if (emailOwner(data.email)) throw new DuplicateEmailError();
      const id = `user_new_${++counter}`;
      const user: AuthUserRecord = { id, active: true, passwordChangedAt: null, ...data };
      users.set(id, user);
      state.phones.set(id, phone);
      state.audit.push({ ...audit, before: null, entityId: id });
      return toRecord(user);
    },
    async update(id, { phone, ...data }, audit) {
      const user = users.get(id);
      if (!user) throw new Error(`missing user ${id}`);
      if (data.email && emailOwner(data.email) && emailOwner(data.email) !== id) {
        throw new DuplicateEmailError();
      }
      Object.assign(user, data);
      if (phone !== undefined) state.phones.set(id, phone);
      state.audit.push({ ...audit, entityId: id });
      return toRecord(user);
    },
    async setPassword(id, passwordHash, at, audit) {
      const user = users.get(id);
      if (!user) throw new Error(`missing user ${id}`);
      user.passwordHash = passwordHash;
      user.passwordChangedAt = at;
      state.audit.push({ ...audit, entityId: id });
    },
  };
  return { repository, state };
}
