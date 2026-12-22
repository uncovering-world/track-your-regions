/**
 * Email/password sign-in, the session's tokens, and the account's password
 * (ADR-0071: each handler takes its parsed input and returns its body). Signing
 * up is `signUpController.ts`.
 *
 * A handler that decides a session sets or clears the refresh cookie on the
 * exchange's response; the access token goes in the body, whose route declares
 * the `token` cache policy.
 */

import passport from 'passport';
import type { z } from 'zod/v4';
import type { RouteExchange } from '../../api/route.js';
import type {
  CodeExchangeAnswer, LoggedOut, PasswordChanged, PublicUser, SessionStarted, SignInAnswer,
} from '../../api/responses/auth.js';
import { badRequest, createError, failure, notFound, readFailure } from '../../middleware/errorHandler.js';
import {
  hashPassword,
  verifyPassword,
  generateAccessToken,
  generateTokenPair,
  rotateRefreshToken,
  revokeRefreshToken,
  findUserById,
  toPublicUser,
  verifyRefreshToken,
  getPasswordHash,
  blacklistAccessToken,
} from '../../services/authService.js';
import { changePasswordFrom } from '../../services/accountPassword.js';
import type { CheckedPassword } from '../../auth/strategies/local.js';
import type { changePasswordSchema, exchangeCodeSchema, loginSchema } from '../../types/auth.js';
import { refuseBreached, wrongCredentials } from './refusals.js';
import { authCodes, clearRefreshCookie, getRefreshToken, setRefreshCookie } from './sessionTokens.js';
import { answerSignIn } from './signIn.js';
import { loggedError } from '../../middleware/loggedError.js';

// =============================================================================
// Email/Password Authentication
// =============================================================================

/**
 * POST /api/auth/login
 * Login with email/password. An account waiting to be erased is answered with
 * that and no session (`answerSignIn`), once its password was right.
 */
export async function login(
  _input: { body: z.output<typeof loginSchema> },
  { req, res }: RouteExchange,
): Promise<SignInAnswer> {
  // The local strategy reads the body passport sees; the schema has already
  // held it to an email and a password.
  let user: Express.User | false;
  let verifiedHash: string | null = null;
  try {
    user = await new Promise<Express.User | false>((resolve, reject) => {
      passport.authenticate('local', { session: false }, (err: Error | null, found: Express.User | false, checked?: Partial<CheckedPassword>) => {
        verifiedHash = checked?.verifiedHash ?? null;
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
  // It names the hash of every password it takes: without one the session would ask for none.
  if (!user || verifiedHash === null) throw wrongCredentials();

  const fullUser = await findUserById(user.id).catch((error: unknown) => {
    console.error('Login error:', loggedError(error));
    throw failure('Login failed', 500);
  });
  if (!fullUser) throw failure('User not found', 500);

  return answerSignIn(fullUser, res, { signedInAt: Date.now() / 1000, verifiedHash });
}

// =============================================================================
// The session
// =============================================================================

/**
 * POST /api/auth/refresh
 * Rotate tokens (refresh token rotation)
 * Reads the refresh token from its httpOnly cookie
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
    throw readFailure(error, 'Failed to get profile');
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
 * Revokes all existing refresh tokens (forces re-login on other devices) and
 * ends the links a forgotten password's letters hold (`accountPassword.ts`).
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

  const incorrect = () => createError('Current password is incorrect', 401);
  const isValid = await verifyPassword(currentPassword, currentHash).catch(changeFailed);
  if (!isValid) throw incorrect();

  if (currentPassword === newPassword) {
    throw badRequest('New password must be different from current password');
  }

  await refuseBreached(newPassword);

  const newHash = await hashPassword(newPassword).catch(changeFailed);
  // False where another password was chosen while this one was being hashed.
  if (!await changePasswordFrom(userId, currentHash, newHash).catch(changeFailed)) throw incorrect();

  // Issue new tokens for the current session
  const user = await findUserById(userId).catch(changeFailed);
  if (!user) throw failure('User not found', 500);

  const tokens = await generateTokenPair(user, newHash).catch(changeFailed);
  // The account was asked to be deleted meanwhile, or its password changed again, which ended this session too.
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

  const answer = await answerSignIn(user, res, { signedInAt: signIn.signedInAt, verifiedHash: null });
  return 'accessToken' in answer ? { accessToken: answer.accessToken } : answer;
}
