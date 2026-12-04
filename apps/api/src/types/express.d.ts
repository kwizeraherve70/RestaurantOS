import type { GuestSessionResponse, StaffUser } from '@resto/shared';

declare global {
  namespace Express {
    interface Request {
      /** Set by `requireAuth` for authenticated staff requests. */
      user?: StaffUser;
      /** Set by `requireGuestSession` for guests seated at a table. */
      guest?: GuestSessionResponse;
    }
  }
}

export {};
