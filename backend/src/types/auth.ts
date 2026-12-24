import { z } from 'zod/v4';
import { COLUMN_WIDTHS, type CheckValue } from '../db/schema.generated.js';

/**
 * Authentication types for Track Your Regions
 */

// =============================================================================
// Database Types
// =============================================================================

// The two enums both sides read, declared once (ADR-0065) and held to the
// schema's own by `db/curationLogActions.test.ts`.
import type { UserRole, AuthProvider } from '@tyr/shared/auth';
export type { UserRole, AuthProvider };

/** `curator_assignments.scope_type`, as its CHECK lists it. */
export type CuratorScopeType = CheckValue<'curator_assignments', 'scope_type'>;

export interface User {
  id: number;
  uuid: string;
  email: string | null;
  displayName: string | null;
  role: UserRole;
  avatarUrl: string | null;
  authProvider: AuthProvider | null;
  providerId: string | null;
  emailVerified: boolean;
  /** Null where the row records no time: the column allows it, and nothing reads an account without one as new. */
  createdAt: Date | null;
  lastSeenAt: Date;
}

export interface UserAuthProvider {
  id: number;
  userId: number;
  provider: AuthProvider;
  providerId: string;
  providerEmail: string | null;
  providerData: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshToken {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  revokedAt: Date | null;
}

// =============================================================================
// JWT Payload
// =============================================================================

export interface JWTPayload {
  sub: number;      // user.id
  uuid: string;     // user.uuid
  role: UserRole;
  iat?: number;
  exp?: number;
  /** When the person signed in, in a token a sign-in issued; a refreshed one has none (#1176). */
  auth_time?: number;
}

// =============================================================================
// API Request/Response Types
// =============================================================================

/**
 * The pair a sign-in issues. Only the access token reaches a response body
 * (`SessionStarted` in `api/responses/auth.ts`); the refresh token goes into its
 * httpOnly cookie.
 */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

// =============================================================================
// Zod Schemas for Validation
// =============================================================================

/**
 * The address a letter is asked for. 254 is the longest one SMTP will carry
 * (RFC 5321 § 4.5.3.1.3), and it is the value stored in users.email —
 * VARCHAR(255) — so the tighter of the two bounds is the real one and stays a
 * literal on purpose.
 */
const letterAddress = z.string().email('Check the email address. It should look like name@example.com.').max(254, 'Email must be at most 254 characters');

/** The token of a letter's link, 64 hex characters. */
const linkToken = z.string().min(1, 'Token is required').max(128);

/** A password a person chooses. */
const newPassword = z.string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

/** `POST /api/auth/register`: the address alone. No name and no password before it is proven (ADR-0310). */
export const registerSchema = z.object({ email: letterAddress });

/** `POST /api/auth/sign-up-link`: whose link it is. */
export const signUpLinkSchema = z.object({ token: linkToken });

/** `POST /api/auth/finish-sign-up`: the link, and what its holder chose (#3408). */
export const finishSignUpSchema = z.object({
  token: linkToken,
  password: newPassword,
  // Trimmed first, so a name of spaces is refused rather than stored and
  // later shown as a blank curator (#998).
  displayName: z.string()
    .trim()
    .min(1, 'Display name is required')
    .max(COLUMN_WIDTHS.users.display_name, `Display name must be at most ${COLUMN_WIDTHS.users.display_name} characters`),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword,
});

/** `POST /api/auth/forgot-password`: the address alone (#640). */
export const forgotPasswordSchema = z.object({ email: letterAddress });

/** `POST /api/auth/password-reset-link`: whose password the link changes. */
export const passwordResetLinkSchema = z.object({ token: linkToken });

/** `POST /api/auth/reset-password`: the link, and the password its holder chose. */
export const resetPasswordSchema = z.object({ token: linkToken, password: newPassword });

/** `POST /api/auth/exchange-code`: the one-time code an OAuth callback put in the address, 64 hex characters. */
export const exchangeCodeSchema = z.object({
  code: z.string().min(1, 'Authorization code is required').max(128),
});

/** `POST /api/auth/delete-account`: the password, for an account that has one. */
export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Password is required').optional(),
});

/** `POST /api/auth/cancel-deletion` and `/erase-account`: the token a sign-in during the 14 days answered, 64 hex characters. */
export const deletionTokenSchema = z.object({
  deletionToken: z.string().min(1, 'Token is required').max(128),
});

/** `GET /api/auth/google`: the address Google may pre-select, as long as an email address can be. */
export const googleStartQuerySchema = z.object({
  login_hint: z.string().max(320).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

// =============================================================================
// Express Augmentation
// =============================================================================

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express augmentation requires `namespace` syntax; module augmentation cannot extend Express.User
  namespace Express {
    interface User {
      id: number;
      uuid: string;
      email: string | null;
      displayName: string | null;
      role: UserRole;
      avatarUrl: string | null;
      emailVerified: boolean;
    }
  }
}
