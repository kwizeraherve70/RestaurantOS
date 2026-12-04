import { Router } from 'express';

import { listStaffQuerySchema } from '@resto/shared';
import type { StaffListResponse } from '@resto/shared';

import { requireAuth } from '@/middleware/require-auth';
import { requireRole } from '@/middleware/require-role';

import type { AuthService } from './auth.service';

/** `GET /?role=` — active staff for pickers (e.g. assigning waiters). Manager, owner. */
export function createStaffRouter(authService: AuthService): Router {
  const router = Router();
  router.get('/', requireAuth(authService), requireRole('manager', 'owner'), async (req, res) => {
    const { role } = listStaffQuerySchema.parse(req.query);
    const body: StaffListResponse = { staff: await authService.listStaff(role) };
    res.json(body);
  });
  return router;
}
