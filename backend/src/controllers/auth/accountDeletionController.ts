/**
 * Deleting one's own account (#1176, ADR-0282): asking for it, and during the
 * 14 days before the erasure, cancelling it or erasing at once.
 */

import type { z } from 'zod/v4';
import type { RouteExchange } from '../../api/route.js';
import type { AccountErased, DeletionRequested, SessionStarted } from '../../api/responses/auth.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { badRequest, createError, failure } from '../../middleware/errorHandler.js';
import { cancelDeletion, eraseAccount, LastAdminError, requestDeletion } from '../../services/accountDeletion.js';
import { findUserById, getPasswordHash, signedInWithin, verifyPassword } from '../../services/authService.js';
import { sendDeletionEmail } from '../../services/emailService.js';
import type { deleteAccountSchema, deletionTokenSchema } from '../../types/auth.js';
import { clearRefreshCookie, deletionTokens, type DeletionChoice } from './sessionTokens.js';
import { startSession } from './signIn.js';

/** How fresh a sign-in confirms who asks, for an account with no password to ask for. */
const FRESH_SIGN_IN_MINUTES = 10;

/** Logs the error's message alone, since a database error's detail quotes the row it is about, and answers `what`. */
function failed(what: string): (error: unknown) => never {
  return (error) => {
    console.error('Account deletion error: %s', error instanceof Error ? error.message : 'unknown error');
    throw failure(what, 500);
  };
}

/** Refuses a caller who has not shown again that the account is theirs. */
async function confirmOwner(userId: number, password: string | undefined, req: AuthenticatedRequest): Promise<void> {
  const hash = await getPasswordHash(userId);
  if (hash === null) {
    if (signedInWithin(req.jwtPayload, FRESH_SIGN_IN_MINUTES)) return;
    throw failure(
      `To delete your account, sign in again and ask within ${FRESH_SIGN_IN_MINUTES} minutes.`, 403, 'RECENT_SIGN_IN_REQUIRED',
    );
  }
  if (password === undefined) throw badRequest('Enter your password to delete your account.');
  if (!(await verifyPassword(password, hash))) throw createError('The password is incorrect.', 401);
}

/**
 * POST /api/auth/delete-account
 * Hides the account and ends every session it has; its row is erased 14 days
 * later. The last admin is refused, by the database's own rule.
 */
export async function deleteAccount(
  { body: { password }, caller }: { body: z.output<typeof deleteAccountSchema>; caller: Express.User },
  { req, res }: RouteExchange,
): Promise<DeletionRequested> {
  await confirmOwner(caller.id, password, req);

  const asked = await requestDeletion(caller.id).catch((error: unknown) => {
    if (error instanceof LastAdminError) {
      throw failure(
        'You are the only administrator, and the site needs one. Make another account an administrator first.', 409, 'LAST_ADMIN',
      );
    }
    return failed('Your account could not be deleted just now. Nothing was changed.')(error);
  });
  // Another tab asked first, and that ended this session. The cookie stays: it
  // may be of the session that a cancellation started since.
  if (!asked) throw createError('Invalid or expired token', 401);
  clearRefreshCookie(res);

  // Not waited for: the account is already going, and a letter that fails or
  // hangs changes nothing about it. The mailer's error may quote the address,
  // so only its code is logged.
  if (asked.email !== null) {
    void sendDeletionEmail(asked.email, asked.erasedAfter).catch((error: unknown) => {
      console.error('The deletion letter to user id=%d was not sent: %s', caller.id, (error as { code?: string } | null)?.code ?? 'no code');
    });
  }
  return { erasedAfter: asked.erasedAfter.toISOString() };
}

/** The choice a deletion token stands for, used up. */
function takeChoice(token: string): DeletionChoice {
  const choice = deletionTokens.take(token);
  if (!choice) throw choiceOver();
  return choice;
}

const choiceOver = (): Error => createError('This choice has expired. Sign in again.', 401);

/**
 * POST /api/auth/cancel-deletion
 * Keeps the account and starts the session its sign-in was not given.
 */
export async function cancelAccountDeletion(
  { body }: { body: z.output<typeof deletionTokenSchema> },
  { res }: RouteExchange,
): Promise<SessionStarted> {
  const { userId, requestedAt, signedInAt } = takeChoice(body.deletionToken);
  const cancelled = await cancelDeletion(userId, requestedAt)
    .catch(failed('The deletion could not be cancelled just now. Sign in again to try once more.'));
  if (!cancelled) throw choiceOver();

  const kept = failed('Your account is kept. Sign in again to go on.');
  const user = await findUserById(userId).catch(kept);
  const session = user && await startSession(user, res, signedInAt).catch(kept);
  // Deleted again from another tab in the same moment.
  if (!session) throw choiceOver();
  return session;
}

/**
 * POST /api/auth/erase-account
 * Erases the account at once instead of waiting out the 14 days.
 */
export async function eraseAccountNow(
  { body }: { body: z.output<typeof deletionTokenSchema> },
): Promise<AccountErased> {
  const { userId, requestedAt } = takeChoice(body.deletionToken);
  const erased = await eraseAccount(userId, requestedAt)
    .catch(failed('Your account could not be erased just now. Sign in again to try once more.'));
  if (!erased) throw choiceOver();
  return { erased: true };
}
