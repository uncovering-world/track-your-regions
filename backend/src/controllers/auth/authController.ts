/**
 * Email/password sign-in, the session's tokens, and the account's password
 * (ADR-0071: each handler takes its parsed input and returns its body).
 *
 * A handler that decides a session sets or clears the refresh cookie on the
 * exchange's response; the access token goes in the body, whose route declares
 * the `token` cache policy.
 */

import passport from 'passport';
import type { z } from 'zod/v4';
import type { RouteExchange } from '../../api/route.js';
import type {
  AuthMessage, CodeExchangeAnswer, LoggedOut, PasswordChanged, PublicUser, SessionStarted, SignInAnswer,
} from '../../api/responses/auth.js';
import { badRequest, createError, failure, notFound } from '../../middleware/errorHandler.js';
import {
  hashPassword,
  verifyPassword,
  findUserByEmail,
  createUser,
  generateAccessToken,
  generateTokenPair,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
  findUserById,
  toPublicUser,
  verifyRefreshToken,
  getPasswordHash,
  updatePasswordHash,
  checkBreachedPassword,
  blacklistAccessToken,
  createVerificationToken,
  verifyEmailToken,
  deleteVerificationTokensForUser,
} from '../../services/authService.js';
import { sendVerificationEmail } from '../../services/emailService.js';
import type {
  changePasswordSchema, exchangeCodeSchema, loginSchema, registerSchema, resendVerificationSchema, verifyEmailSchema,
} from '../../types/auth.js';
import { authCodes, clearRefreshCookie, getRefreshToken, setRefreshCookie } from './sessionTokens.js';
import { answerSignIn } from './signIn.js';
import { loggedError } from '../../middleware/loggedError.js';

/** The sentence a breached password is refused with, naming how often it leaked. */
function breachedPassword(breachCount: number): Error {
  return badRequest(
    `This password has appeared in ${breachCount.toLocaleString()} data breaches. Please choose a different password.`,
  );
}

// =============================================================================
// Email/Password Authentication
// =============================================================================

/**
 * POST /api/auth/register
 * Register a new user with email/password.
 * Always returns the same response regardless of whether the email exists
 * (credential enumeration resistance — OWASP ASVS V6.3.8).
 * No auto-login; user must verify email first.
 */
export async function register(
  { body: { email, password, displayName } }: { body: z.output<typeof registerSchema> },
): Promise<AuthMessage> {
  let breachCount = 0;
  try {
    const existingUser = await findUserByEmail(email);

    if (existingUser) {
      // If existing user is unverified and local, silently resend verification
      if (!existingUser.emailVerified && existingUser.authProvider === 'local') {
        try {
          await deleteVerificationTokensForUser(existingUser.id);
          const token = await createVerificationToken(existingUser.id);
          await sendVerificationEmail(email, token);
        } catch {
          // Silently fail — don't leak that the account exists
        }
      }
      // Always return the same response (no 409, no leak), below
    } else {
      // Check against breached password database (HIBP k-Anonymity)
      breachCount = await checkBreachedPassword(password);
      if (breachCount === 0) {
        const passwordHash = await hashPassword(password);
        const user = await createUser({
          email,
          passwordHash,
          displayName,
          authProvider: 'local',
          emailVerified: false,
        });

        // Create verification token and send email
        const token = await createVerificationToken(user.id);
        await sendVerificationEmail(email, token);
      }
    }
  } catch (error) {
    console.error('Registration error:', loggedError(error));
    throw failure('Registration failed', 500);
  }
  if (breachCount > 0) throw breachedPassword(breachCount);

  return { message: 'Check your email to verify your account' };
}

/**
 * POST /api/auth/login
 * Login with email/password. An account waiting to be erased is answered with
 * that and no session (`answerSignIn`), once its password was right.
 * Rejects unverified local accounts with a specific error code so the
 * frontend can show a "resend verification email" option.
 */
export async function login(
  _input: { body: z.output<typeof loginSchema> },
  { req, res }: RouteExchange,
): Promise<SignInAnswer> {
  // The local strategy reads the body passport sees; the schema has already
  // held it to an email and a password.
  let user: Express.User | false;
  try {
    user = await new Promise<Express.User | false>((resolve, reject) => {
      passport.authenticate('local', { session: false }, (err: Error | null, found: Express.User | false) => {
        if (err) reject(err);
        else resolve(found);
      })(req, res, reject);
    });
  } catch (error) {
    console.error('Login error:', loggedError(error));
    throw failure('Authentication failed', 500);
  }

  // The strategy says the same of every refusal, so as not to tell which
  // part was wrong; a fixed sentence keeps it that way whatever it passes.
  if (!user) throw createError('Invalid email or password', 401);

  const fullUser = await findUserById(user.id).catch((error: unknown) => {
    console.error('Login error:', loggedError(error));
    throw failure('Login failed', 500);
  });
  if (!fullUser) throw failure('User not found', 500);

  // Block login for unverified local accounts
  if (!fullUser.emailVerified && fullUser.authProvider === 'local') {
    throw failure('Please verify your email before logging in', 403, 'EMAIL_NOT_VERIFIED');
  }

  return answerSignIn(fullUser, res, Date.now() / 1000);
}

// =============================================================================
// Email Verification
// =============================================================================

/**
 * POST /api/auth/verify-email
 * Verify email address using the token from the verification link.
 * On success: auto-logs in the user (generates token pair).
 */
export async function verifyEmail(
  { body: { token } }: { body: z.output<typeof verifyEmailSchema> },
  { res }: RouteExchange,
): Promise<SessionStarted> {
  let user: Awaited<ReturnType<typeof verifyEmailToken>>;
  try {
    user = await verifyEmailToken(token);
  } catch (error) {
    console.error('Email verification error:', loggedError(error));
    throw failure('Email verification failed', 500);
  }

  // Generate tokens (auto-login after verification)
  const tokens = user && await generateTokenPair(user).catch((error: unknown) => {
    console.error('Email verification error:', loggedError(error));
    throw failure('Email verification failed', 500);
  });
  // No tokens: the account was asked to be deleted since the link was read,
  // which ends its links with its sessions.
  if (!user || !tokens) throw badRequest('Invalid or expired verification link');
  setRefreshCookie(res, tokens.refreshToken);
  return { accessToken: tokens.accessToken, user: toPublicUser(user) };
}

/**
 * POST /api/auth/resend-verification
 * Resend verification email. Always returns the same response regardless
 * of whether the email exists (credential enumeration resistance).
 */
export async function resendVerification(
  { body: { email } }: { body: z.output<typeof resendVerificationSchema> },
): Promise<AuthMessage> {
  try {
    const user = await findUserByEmail(email);

    // Only resend for unverified local accounts
    if (user && !user.emailVerified && user.authProvider === 'local') {
      await deleteVerificationTokensForUser(user.id);
      const token = await createVerificationToken(user.id);
      await sendVerificationEmail(email, token);
    }
  } catch (error) {
    console.error('Resend verification error:', loggedError(error));
    throw failure('Failed to resend verification email', 500);
  }
  // Always return the same response (credential enumeration resistance)
  return { message: 'If an account exists with this email, a verification link has been sent' };
}

// =============================================================================
// The session
// =============================================================================

/**
 * POST /api/auth/refresh
 * Rotate tokens (refresh token rotation)
 * Reads refresh token from httpOnly cookie (or body for migration)
 */
export async function refresh(_input: unknown, { req, res }: RouteExchange): Promise<SessionStarted> {
  const refreshToken = getRefreshToken(req);
  if (!refreshToken) throw createError('No refresh token provided', 401);

  // A refused token clears the cookie with its 401, so the web stops offering it.
  const refuse = (sentence: string): Error => {
    clearRefreshCookie(res);
    return createError(sentence, 401);
  };

  try {
    // Verify and get user ID from refresh token
    const tokenData = await verifyRefreshToken(refreshToken);
    if (!tokenData) throw refuse('Invalid or expired refresh token');

    const user = await findUserById(tokenData.userId);
    if (!user) throw refuse('User not found');

    // The access token before the refresh token, as `createRefreshToken` asks,
    // and naming no sign-in: a refresh is not one.
    const accessToken = generateAccessToken(user);
    // Rotate refresh token (revoke old, create new)
    const newRefreshToken = await rotateRefreshToken(refreshToken);
    if (!newRefreshToken) throw refuse('Token rotation failed');

    setRefreshCookie(res, newRefreshToken);
    return { accessToken, user: toPublicUser(user) };
  } catch (error) {
    if ((error as { statusCode?: unknown }).statusCode === 401) throw error;
    console.error('Refresh error:', loggedError(error));
    throw failure('Token refresh failed', 500);
  }
}

/**
 * POST /api/auth/logout
 * Invalidate refresh token and clear cookie
 */
export async function logout(_input: unknown, { req, res }: RouteExchange): Promise<LoggedOut> {
  try {
    // Blacklist the access token so it can't be used for the remaining ~15 min (V7.4.1)
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      blacklistAccessToken(authHeader.substring(7));
    }

    const refreshToken = getRefreshToken(req);
    if (refreshToken) {
      await revokeRefreshToken(refreshToken);
    }
  } catch (error) {
    console.error('Logout error:', loggedError(error));
    // Still answer success - we don't want to leak info
  }
  clearRefreshCookie(res);
  return { success: true };
}

/**
 * GET /api/auth/me
 * Get current user profile
 */
export async function getProfile({ caller }: { caller: Express.User }): Promise<PublicUser> {
  let user: Awaited<ReturnType<typeof findUserById>>;
  try {
    user = await findUserById(caller.id);
  } catch (error) {
    console.error('Get profile error:', loggedError(error));
    throw failure('Failed to get profile', 500);
  }
  if (!user) throw notFound('User not found');
  return toPublicUser(user);
}

// =============================================================================
// Password Change
// =============================================================================

/**
 * POST /api/auth/change-password
 * Change password for local-auth users. Requires current password.
 * Revokes all existing refresh tokens (forces re-login on other devices).
 *
 * A wrong current password is a 401, which the web's call reads apart from an
 * expired token (`docs/tech/authentication.md` § Password Security).
 */
export async function changePassword(
  { body: { currentPassword, newPassword }, caller }: {
    body: z.output<typeof changePasswordSchema>;
    caller: Express.User;
  },
  { res }: RouteExchange,
): Promise<PasswordChanged> {
  const userId = caller.id;

  const currentHash = await getPasswordHash(userId).catch(changeFailed);
  if (!currentHash) throw badRequest('Password change is not available for OAuth accounts');

  const isValid = await verifyPassword(currentPassword, currentHash).catch(changeFailed);
  if (!isValid) throw createError('Current password is incorrect', 401);

  if (currentPassword === newPassword) {
    throw badRequest('New password must be different from current password');
  }

  const breachCount = await checkBreachedPassword(newPassword).catch(changeFailed);
  if (breachCount > 0) throw breachedPassword(breachCount);

  try {
    const newHash = await hashPassword(newPassword);
    await updatePasswordHash(userId, newHash);

    // Revoke all refresh tokens (forces re-login on all devices)
    await revokeAllUserRefreshTokens(userId);
  } catch (error) {
    changeFailed(error);
  }

  // Issue new tokens for the current session
  const user = await findUserById(userId).catch(changeFailed);
  if (!user) throw failure('User not found', 500);

  const tokens = await generateTokenPair(user).catch(changeFailed);
  // The account was asked to be deleted meanwhile, which ended this session too.
  if (!tokens) throw createError('Invalid or expired token', 401);
  setRefreshCookie(res, tokens.refreshToken);
  return {
    accessToken: tokens.accessToken,
    message: 'Password changed successfully. All other sessions have been logged out.',
  };
}

function changeFailed(error: unknown): never {
  console.error('Change password error:', loggedError(error));
  throw failure('Password change failed', 500);
}

// =============================================================================
// OAuth Authorization Code Exchange
// =============================================================================

/**
 * POST /api/auth/exchange-code
 * Exchange a one-time authorization code for the session the sign-in starts.
 * Sets refresh token as httpOnly cookie, returns access token in body; an
 * account waiting to be erased is answered as at the login (`answerSignIn`).
 */
export async function exchangeCode(
  { body: { code } }: { body: z.output<typeof exchangeCodeSchema> },
  { res }: RouteExchange,
): Promise<CodeExchangeAnswer> {
  const signIn = authCodes.take(code);
  const user = signIn && await findUserById(signIn.userId).catch((error: unknown) => {
    console.error('Code exchange error:', loggedError(error));
    throw failure('Login failed', 500);
  });
  if (!signIn || !user) throw createError('Invalid or expired authorization code', 401);

  const answer = await answerSignIn(user, res, signIn.signedInAt);
  return 'accessToken' in answer ? { accessToken: answer.accessToken } : answer;
}
