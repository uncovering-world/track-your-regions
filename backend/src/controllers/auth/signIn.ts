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
import { generateTokenPair, getPasswordHash, toPublicUser } from '../../services/authService.js';
import type { User } from '../../types/auth.js';
import { wrongCredentials } from './refusals.js';
import { deletionTokens, setRefreshCookie } from './sessionTokens.js';
import { loggedError } from '../../middleware/loggedError.js';

/** What proved who signs in: when, in a JWT's seconds, and the password hash it was checked against, null for a provider's sign-in. */
export interface SignInProof {
  readonly signedInAt: number;
  readonly verifiedHash: string | null;
}

/** A session of the account: its refresh cookie set, its access token in the body. Null where the account starts none (`createRefreshToken`). */
export async function startSession(user: User, res: Response, { signedInAt, verifiedHash }: SignInProof): Promise<SessionStarted | null> {
  const tokens = await generateTokenPair(user, verifiedHash, signedInAt);
  if (!tokens) return null;
  setRefreshCookie(res, tokens.refreshToken);
  return { accessToken: tokens.accessToken, user: toPublicUser(user) };
}

/** The answer to a sign-in. One whose password was changed since it was checked is answered as a wrong password is. */
export async function answerSignIn(user: User, res: Response, proof: SignInProof): Promise<SignInAnswer> {
  const { signedInAt, verifiedHash } = proof;
  let changed: boolean;
  try {
    const session = await startSession(user, res, proof);
    if (session) return session;
    changed = verifiedHash !== null && await getPasswordHash(user.id) !== verifiedHash;
    const waiting = changed ? null : await waitingAccount(user.id);
    if (waiting) {
      return {
        deletionToken: deletionTokens.issue({ userId: user.id, requestedAt: waiting.requestedAt, signedInAt, verifiedHash }),
        erasedAfter: waiting.erasedAfter.toISOString(),
      };
    }
  } catch (error) {
    console.error('Login error:', loggedError(error));
    throw failure('Login failed', 500);
  }
  if (changed) throw wrongCredentials();
  // Cancelled or erased in another tab between the two reads.
  throw failure('Your account changed while you were signing in. Sign in again.', 409);
}
