import bcrypt from 'bcryptjs';
import { jwtVerify, SignJWT } from 'jose';

import { API_ERROR_CODES, ROLES } from '@resto/shared';
import type { LoginRequest, Role, StaffMember, StaffUser } from '@resto/shared';

import { AppError } from '@/lib/app-error';

import type { AuthRepository, AuthUserRecord } from './auth.repository';

export const PASSWORD_HASH_COST = 12;

// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', PASSWORD_HASH_COST);

export interface AuthServiceOptions {
  repository: AuthRepository;
  jwtSecret: string;
  sessionTtlSeconds: number;
  /** Audience claim; the restaurant slug, so a token from one instance is useless on another. */
  audience: string;
  /** Lifetime of a guest's table-session token. Defaults to 12 hours. */
  guestTtlSeconds?: number;
  now?: () => Date;
}

/** Claims of the anonymous token a guest gets after scanning a table's QR code. */
export interface GuestClaims {
  tableSessionId: string;
  tableId: string;
}

export interface GuestTokenResult {
  token: string;
  expiresInSeconds: number;
}

export interface LoginResult {
  user: StaffUser;
  token: string;
  expiresInSeconds: number;
}

export interface AuthService {
  login(input: LoginRequest): Promise<LoginResult>;
  verifySession(token: string): Promise<StaffUser>;
  /** Active staff member by id, or null. Lets other modules validate assignments. */
  findActiveStaff(id: string): Promise<StaffUser | null>;
  /** Active staff for pickers, optionally of one role. */
  listStaff(role?: Role): Promise<StaffMember[]>;
  issueGuestToken(claims: GuestClaims): Promise<GuestTokenResult>;
  /** Checks the signature and expiry only; callers check the session is still open. */
  verifyGuestToken(token: string): Promise<GuestClaims>;
}

function toStaffUser(record: AuthUserRecord): StaffUser {
  return { id: record.id, name: record.name, email: record.email, role: record.role };
}

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  const { repository, sessionTtlSeconds, audience } = options;
  const now = options.now ?? (() => new Date());
  const secret = new TextEncoder().encode(options.jwtSecret);
  const issuer = 'restaurantos-api';
  // A distinct issuer means a guest token is never accepted as a staff session, and vice versa.
  const guestIssuer = 'restaurantos-guest';
  const guestTtlSeconds = options.guestTtlSeconds ?? 12 * 60 * 60;

  const invalidCredentials = () =>
    new AppError(API_ERROR_CODES.invalidCredentials, 401, 'Email or password is incorrect');

  return {
    async login({ email, password }) {
      const record = await repository.findByEmail(email);
      const passwordMatches = await bcrypt.compare(password, record?.passwordHash ?? DUMMY_HASH);
      if (!record || !record.active || !passwordMatches) throw invalidCredentials();

      const issuedAt = now();
      await repository.recordLogin(record.id, issuedAt);

      const issuedAtSeconds = Math.floor(issuedAt.getTime() / 1000);
      const token = await new SignJWT({ role: record.role })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(record.id)
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt(issuedAtSeconds)
        .setExpirationTime(issuedAtSeconds + sessionTtlSeconds)
        .sign(secret);

      return { user: toStaffUser(record), token, expiresInSeconds: sessionTtlSeconds };
    },

    async verifySession(token) {
      let subject: string | undefined;
      let issuedAtSeconds = 0;
      try {
        const { payload } = await jwtVerify(token, secret, {
          issuer,
          audience,
          algorithms: ['HS256'],
          currentDate: now(),
        });
        if (!isRole(payload.role)) throw new Error('Missing role claim');
        subject = payload.sub;
        issuedAtSeconds = payload.iat ?? 0;
      } catch {
        throw AppError.unauthenticated('Session is invalid or expired');
      }
      if (!subject) throw AppError.unauthenticated('Session is invalid or expired');

      // Re-read the user so deactivation and role changes take effect immediately.
      const record = await repository.findById(subject);
      if (!record || !record.active) throw AppError.unauthenticated('Session is no longer valid');
      // A password reset signs the person out everywhere. `iat` has whole-second precision.
      if (
        record.passwordChangedAt &&
        issuedAtSeconds < Math.floor(record.passwordChangedAt.getTime() / 1000)
      ) {
        throw AppError.unauthenticated('Session is no longer valid');
      }
      return toStaffUser(record);
    },

    async findActiveStaff(id) {
      const record = await repository.findById(id);
      return record?.active ? toStaffUser(record) : null;
    },

    listStaff: (role) => repository.listActive(role),

    async issueGuestToken({ tableSessionId, tableId }) {
      const issuedAtSeconds = Math.floor(now().getTime() / 1000);
      const token = await new SignJWT({ tid: tableId })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(tableSessionId)
        .setIssuer(guestIssuer)
        .setAudience(audience)
        .setIssuedAt(issuedAtSeconds)
        .setExpirationTime(issuedAtSeconds + guestTtlSeconds)
        .sign(secret);
      return { token, expiresInSeconds: guestTtlSeconds };
    },

    async verifyGuestToken(token) {
      try {
        const { payload } = await jwtVerify(token, secret, {
          issuer: guestIssuer,
          audience,
          algorithms: ['HS256'],
          currentDate: now(),
        });
        if (typeof payload.sub !== 'string' || typeof payload.tid !== 'string') {
          throw new Error('Missing guest claims');
        }
        return { tableSessionId: payload.sub, tableId: payload.tid };
      } catch {
        throw AppError.unauthenticated('Table session is invalid or expired');
      }
    },
  };
}
