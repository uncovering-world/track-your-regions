/**
 * The refresh token's cookie and the one-time codes an OAuth callback hands the
 * web in its address, shared by the auth handlers.
 */

import crypto from 'crypto';
import type { Request, Response } from 'express';
import { REFRESH_TOKEN_EXPIRY_DAYS } from '../../services/authService.js';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// =============================================================================
// Refresh Token Cookie
// =============================================================================

const REFRESH_COOKIE_NAME = 'tyr-refresh-token';

export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: IS_PRODUCTION ? 'strict' : 'lax',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: IS_PRODUCTION ? 'strict' : 'lax',
    path: '/api/auth',
  });
}

/** Read refresh token from cookie, falling back to request body for migration */
export function getRefreshToken(req: Request): string | null {
  return req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken || null;
}

// =============================================================================
// One-time tokens: a word for one step, kept in this process's memory
// =============================================================================

/**
 * A store of one-time tokens: 32 random bytes each, taken once, and only within
 * its time. None is a JWT, so no route that takes an access token reads one as
 * a caller, and each kind has a store of its own, so one kind never opens
 * another's door. A restart forgets them all: the person signs in again.
 */
function oneTimeTokens<T>(ttlMs: number): { issue(held: T): string; take(token: string): T | null } {
  const pending = new Map<string, { held: T; issuedAt: number }>();
  // Expired ones nobody took go every 5 minutes; unref'd, so it holds no
  // process open that has nothing else to do.
  setInterval(() => {
    const now = Date.now();
    for (const [token, { issuedAt }] of pending) {
      if (now - issuedAt > ttlMs) pending.delete(token);
    }
  }, 5 * 60 * 1000).unref();
  return {
    issue(held) {
      const token = crypto.randomBytes(32).toString('hex');
      pending.set(token, { held, issuedAt: Date.now() });
      return token;
    },
    take(token) {
      const entry = pending.get(token);
      if (!entry) return null;
      pending.delete(token);
      return Date.now() - entry.issuedAt > ttlMs ? null : entry.held;
    },
  };
}

/** Who signed in with a provider and when, in a JWT's seconds: what an OAuth callback's code stands for. */
export interface ProviderSignIn {
  readonly userId: number;
  readonly signedInAt: number;
}

/**
 * The code an OAuth callback puts in the address it redirects to. It holds no
 * session: the exchange starts one, so a code under way when its account is
 * asked to be deleted is answered as any sign-in is from then on.
 */
export const authCodes = oneTimeTokens<ProviderSignIn>(60_000);

/** The request a sign-in was answered with instead of a session, and that sign-in. */
export interface DeletionChoice extends ProviderSignIn {
  readonly requestedAt: string;
  /** The password hash the sign-in was checked against, or null where a provider made it. */
  readonly verifiedHash: string | null;
}

/**
 * What a sign-in to an account waiting to be erased is answered with: it
 * cancels the deletion or erases the account, once, and opens nothing else
 * (ADR-0282). It names the request it was given for, so one kept from an
 * earlier request answers no later one, and the password it was given to, so
 * one from before a change of the password answers nothing.
 */
export const deletionTokens = oneTimeTokens<DeletionChoice>(10 * 60_000);
