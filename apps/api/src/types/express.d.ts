import type { StaffUser } from '@resto/shared';

declare global {
  namespace Express {
    interface Request {
      /** Set by `requireAuth` for authenticated staff requests. */
      user?: StaffUser;
    }
  }
}

export {};
