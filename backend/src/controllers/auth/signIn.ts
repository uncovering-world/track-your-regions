/**
 * What a sign-in answers once its credential was right, however it was made:
 * a session, or for an account its owner asked to delete, that it waits to be
 * erased and the one-time token that cancels that or erases it now (#1176,
 * ADR-0282). Nothing before a right credential says which of the two it is.
 */

import type { Response } from 'express';
import type { SessionStarted, SignInAnswer } from '../../api/responses/auth.js';
import { failure } from '../../middleware/errorHandler.js';
import { waitingAccount } from '../../services/accountDeletion.js';
import { generateTokenPair, toPublicUser } from '../../services/authService.js';
import type { User } from '../../types/auth.js';
import { deletionTokens, setRefreshCookie } from './sessionTokens.js';
import { loggedError } from '../../middleware/loggedError.js';

/** A session of the account: its refresh cookie set, its access token in the body. Null where the account starts none. */
export async function startSession(user: User, res: Response, signedInAt: number): Promise<SessionStarted | null> {
  const tokens = await generateTokenPair(user, signedInAt);
  if (!tokens) return null;
  setRefreshCookie(res, tokens.refreshToken);
  return { accessToken: tokens.accessToken, user: toPublicUser(user) };
}

/** The answer to a sign-in made at `signedInAt`, in a JWT's seconds. */
export async function answerSignIn(user: User, res: Response, signedInAt: number): Promise<SignInAnswer> {
  try {
    const session = await startSession(user, res, signedInAt);
    if (session) return session;
    const waiting = await waitingAccount(user.id);
    if (waiting) {
      return {
        deletionToken: deletionTokens.issue({ userId: user.id, requestedAt: waiting.requestedAt, signedInAt }),
        erasedAfter: waiting.erasedAfter.toISOString(),
      };
    }
  } catch (error) {
    console.error('Login error:', loggedError(error));
    throw failure('Login failed', 500);
  }
  // Cancelled or erased in another tab between the two reads.
  throw failure('Your account changed while you were signing in. Sign in again.', 409);
}
