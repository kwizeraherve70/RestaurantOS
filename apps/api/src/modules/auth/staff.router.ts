import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';

import {
  createStaffInputSchema,
  listStaffQuerySchema,
  resetStaffPasswordInputSchema,
  updateStaffInputSchema,
} from '@resto/shared';
import type {
  ManagedStaff,
  ManagedStaffListResponse,
  StaffListResponse,
  StaffUser,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import { requireAuth } from '@/middleware/require-auth';
import { requireRole } from '@/middleware/require-role';

import type { AuthService } from './auth.service';
import type { StaffService } from './staff.service';

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });

function staffOf(req: Request): StaffUser {
  if (!req.user) throw AppError.unauthenticated();
  return req.user;
}

/**
 * Manager, owner (which accounts a manager may change is decided by the staff service):
 * - `GET /?role=` — active staff for pickers (e.g. assigning waiters).
 * - `GET /manage` — every account with contact details and status.
 * - `POST /`, `PATCH /:id`, `POST /:id/password`.
 */
export function createStaffRouter(authService: AuthService, staffService: StaffService): Router {
  const router = Router();
  router.use(requireAuth(authService), requireRole('manager', 'owner'));

  router.get('/', async (req, res) => {
    const { role } = listStaffQuerySchema.parse(req.query);
    const body: StaffListResponse = { staff: await authService.listStaff(role) };
    res.json(body);
  });

  router.get('/manage', async (_req, res) => {
    const body: ManagedStaffListResponse = { staff: await staffService.list() };
    res.json(body);
  });

  router.post('/', async (req, res) => {
    const input = createStaffInputSchema.parse(req.body);
    const body: ManagedStaff = await staffService.create(staffOf(req), input);
    res.status(201).json(body);
  });

  router.patch('/:id', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateStaffInputSchema.parse(req.body);
    const body: ManagedStaff = await staffService.update(staffOf(req), id, input);
    res.json(body);
  });

  router.post('/:id/password', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = resetStaffPasswordInputSchema.parse(req.body);
    await staffService.resetPassword(staffOf(req), id, input);
    res.status(204).end();
  });

  return router;
}
