import bcrypt from 'bcryptjs';

import { API_ERROR_CODES, manageableRoles } from '@resto/shared';
import type {
  CreateStaffInput,
  ManagedStaff,
  ResetStaffPasswordInput,
  Role,
  StaffUser,
  UpdateStaffInput,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';

import { PASSWORD_HASH_COST } from './auth.service';
import { DuplicateEmailError } from './staff.repository';
import type { ManagedStaffRecord, StaffColumns, StaffRepository } from './staff.repository';

/** The slice of the tables service this module needs. */
export interface WaiterAssignments {
  /** Takes the person off every table they are assigned to; returns how many. */
  releaseWaiter(userId: string): Promise<number>;
}

export interface StaffServiceOptions {
  repository: StaffRepository;
  floor: WaiterAssignments;
  /** bcrypt cost; tests lower it. Defaults to the login hash cost. */
  hashCost?: number;
  now?: () => Date;
}

/**
 * Staff accounts for the admin staff screen.
 *
 * Rules:
 * - Owners manage everyone; managers manage kitchen and waiter accounts only (and can only
 *   give those roles), so a manager can never create or take over an owner or manager.
 * - Nobody changes their own role or deactivates themselves. With the rule above this keeps at
 *   least one active owner: only an owner can demote or deactivate another owner.
 * - A password reset signs the person out of every device.
 * - Leaving the floor (deactivated, or no longer a waiter) unassigns their tables so new orders
 *   alert all waiters instead of nobody.
 */
export interface StaffService {
  list(): Promise<ManagedStaff[]>;
  create(actor: StaffUser, input: CreateStaffInput): Promise<ManagedStaff>;
  update(actor: StaffUser, id: string, input: UpdateStaffInput): Promise<ManagedStaff>;
  resetPassword(actor: StaffUser, id: string, input: ResetStaffPasswordInput): Promise<void>;
}

function toManagedStaff(record: ManagedStaffRecord): ManagedStaff {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    phone: record.phone,
    role: record.role,
    active: record.active,
    lastLoginAt: record.lastLoginAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    assignedTables: record.assignedTables,
  };
}

const emailTaken = () =>
  new AppError(API_ERROR_CODES.conflict, 409, 'Another account already uses this email');

export function createStaffService(options: StaffServiceOptions): StaffService {
  const { repository, floor } = options;
  const hashCost = options.hashCost ?? PASSWORD_HASH_COST;
  const now = options.now ?? (() => new Date());

  async function requireManageable(actor: StaffUser, id: string): Promise<ManagedStaffRecord> {
    const target = await repository.findById(id);
    if (!target) throw AppError.notFound('Staff member not found');
    if (target.id !== actor.id && !manageableRoles(actor.role).includes(target.role)) {
      throw AppError.forbidden('Only an owner can manage owners and managers');
    }
    return target;
  }

  function assertCanGive(actor: StaffUser, role: Role) {
    if (!manageableRoles(actor.role).includes(role)) {
      throw AppError.forbidden('Only an owner can give the owner or manager role');
    }
  }

  async function withEmailCheck<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DuplicateEmailError) throw emailTaken();
      throw error;
    }
  }

  return {
    async list() {
      return (await repository.list()).map(toManagedStaff);
    },

    async create(actor, input) {
      assertCanGive(actor, input.role);
      if (await repository.findIdByEmail(input.email)) throw emailTaken();
      const passwordHash = await bcrypt.hash(input.password, hashCost);
      const record = await withEmailCheck(() =>
        repository.create(
          {
            name: input.name,
            email: input.email,
            phone: input.phone ?? null,
            role: input.role,
            passwordHash,
          },
          {
            actorId: actor.id,
            action: 'staff.created',
            after: { name: input.name, email: input.email, role: input.role },
          },
        ),
      );
      return toManagedStaff(record);
    },

    async update(actor, id, input) {
      const target = await requireManageable(actor, id);
      const self = target.id === actor.id;
      if (self && input.role !== undefined && input.role !== target.role) {
        throw AppError.forbidden('You cannot change your own role');
      }
      if (self && input.active === false) {
        throw AppError.forbidden('You cannot deactivate your own account');
      }
      if (input.role !== undefined && input.role !== target.role) assertCanGive(actor, input.role);

      if (input.email !== undefined && input.email !== target.email) {
        const owner = await repository.findIdByEmail(input.email);
        if (owner && owner !== id) throw emailTaken();
      }

      // Only the fields that change, so the audit row shows exactly what moved.
      const changes: StaffColumns = {};
      const before: Record<string, unknown> = {};
      for (const key of ['name', 'email', 'phone', 'role', 'active'] as const) {
        const value = input[key];
        if (value !== undefined && value !== target[key]) {
          Object.assign(changes, { [key]: value });
          before[key] = target[key];
        }
      }
      if (Object.keys(changes).length === 0) return toManagedStaff(target);

      const leavesFloor =
        target.role === 'waiter' &&
        (changes.active === false || (changes.role !== undefined && changes.role !== 'waiter'));
      // Before the update: a failure here leaves the account untouched rather than an inactive
      // waiter still assigned to tables.
      if (leavesFloor) await floor.releaseWaiter(id);

      const record = await withEmailCheck(() =>
        repository.update(id, changes, {
          actorId: actor.id,
          action: 'staff.updated',
          before: before as Record<string, string | boolean | null>,
          after: changes as Record<string, string | boolean | null>,
        }),
      );
      return toManagedStaff(record);
    },

    async resetPassword(actor, id, input) {
      await requireManageable(actor, id);
      const passwordHash = await bcrypt.hash(input.password, hashCost);
      await repository.setPassword(id, passwordHash, now(), {
        actorId: actor.id,
        action: 'staff.password_reset',
        before: null,
        after: null,
      });
    },
  };
}
