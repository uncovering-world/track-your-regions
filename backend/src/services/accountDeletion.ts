/**
 * An account its owner asked to delete (#1176, ADR-0282): hidden and signed
 * out at once, erased 14 days later, and until then cancelled or erased by its
 * owner. The one writer of `users.deletion_requested_at`.
 *
 * A session is refused to such an account where one would start
 * (`createRefreshToken`), under a lock the request's own statement conflicts
 * with, so a sign-in or a refresh beside the request either commits first and
 * is revoked with the rest, or finds the account waiting and starts nothing.
 */

import { ACCOUNT_DELETION_DAYS } from '@tyr/shared/auth';
import { pool, rollbackQuietly } from '../db/index.js';
import { loggedError } from '../middleware/loggedError.js';
import { cutAccessTokens, deleteSpentTokenCuts } from './accessTokenCuts.js';

/** The interval between the request and the erasure. In hours, so no change of clocks in the session's time zone moves it. */
const TERM_SQL = `make_interval(hours => ${ACCOUNT_DELETION_DAYS * 24})`;

/** How often the accounts whose days have passed are erased. */
export const ERASURE_EVERY_MS = 60 * 60 * 1000;

/** An account waiting to be erased: which request it waits on, and the moment it is erased after. */
export interface WaitingAccount {
  /** `deletion_requested_at` as the database writes it, to the microsecond: what a later answer names the request by. */
  readonly requestedAt: string;
  readonly erasedAfter: Date;
}

interface WaitingRow { requested_at: string; erased_after: Date }

const waitingOf = (row: WaitingRow): WaitingAccount => ({ requestedAt: row.requested_at, erasedAfter: row.erased_after });

/** What the last admin is refused with; the trigger `keep_one_admin` (`db/init/16-accounts.sql`) decides who that is. */
export class LastAdminError extends Error {}

const isLastAdminRefusal = (error: unknown): boolean =>
  (error as { constraint?: unknown } | null)?.constraint === 'keep_one_admin';

/**
 * Asks for the account to be deleted: it starts no session from here on, and
 * every one it has ends. Null where there is nothing to ask of, because the
 * account is already waiting or is gone. The caller has confirmed who asks.
 */
export async function requestDeletion(userId: number): Promise<(WaitingAccount & { readonly email: string | null }) | null> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // First: the row's lock orders this request against every session being started.
    const asked = await client.query<WaitingRow & { email: string | null }>(
      `UPDATE users SET deletion_requested_at = now()
        WHERE id = $1 AND deletion_requested_at IS NULL
        RETURNING deletion_requested_at::text AS requested_at, deletion_requested_at + ${TERM_SQL} AS erased_after, email`,
      [userId],
    );
    const request = asked.rows[0];
    if (!request) {
      // Nothing was asked, so nothing ends: a session it has is one that a cancellation started since.
      await client.query('COMMIT');
      return null;
    }
    const refuseTokens = await cutAccessTokens(client, userId);
    await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    await client.query('COMMIT');
    refuseTokens();
    return { ...waitingOf(request), email: request.email };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    if (isLastAdminRefusal(error)) throw new LastAdminError();
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** The request the account waits on, or null where it is not waiting. */
export async function waitingAccount(userId: number): Promise<WaitingAccount | null> {
  const { rows } = await pool.query<WaitingRow>(
    `SELECT deletion_requested_at::text AS requested_at, deletion_requested_at + ${TERM_SQL} AS erased_after
       FROM users WHERE id = $1 AND deletion_requested_at IS NOT NULL`,
    [userId],
  );
  return rows[0] ? waitingOf(rows[0]) : null;
}

/**
 * Holds an answer to the request it was given for, and to the password its
 * sign-in was checked against: one changed since shut out whoever knew it.
 * Null, of a provider's sign-in, asks for none.
 */
const ANSWERS_SQL = 'id = $1 AND deletion_requested_at = $2::timestamptz AND ($3::text IS NULL OR password_hash = $3)';

/** Keeps the account after all. False where the answer is to another request or by another password (`ANSWERS_SQL`). */
export async function cancelDeletion(userId: number, requestedAt: string, verifiedHash: string | null): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE users SET deletion_requested_at = NULL WHERE ${ANSWERS_SQL}`,
    [userId, requestedAt, verifiedHash],
  );
  return rowCount === 1;
}

/** Erases the account now, with everything recorded about the person (`docs/tech/authentication.md` § Deleting an account). False as `cancelDeletion` is. */
export async function eraseAccount(userId: number, requestedAt: string, verifiedHash: string | null): Promise<boolean> {
  const { rowCount } = await pool.query(
    `DELETE FROM users WHERE ${ANSWERS_SQL}`,
    [userId, requestedAt, verifiedHash],
  );
  return rowCount === 1;
}

/**
 * Erases every account whose 14 days have passed, each in a statement of its
 * own, so one that fails leaves the others erased and is tried again by the
 * next pass. The delete asks the date again, so an account cancelled since the
 * list was read stays, and of two processes erasing one account the second
 * finds it gone. The cuts no living token is older than go with the same pass.
 * Failures are logged by the account's id; none is thrown.
 */
export async function eraseDueAccounts(): Promise<void> {
  const failed = (what: string, error: unknown): void =>
    console.error('%s:', what, loggedError(error));
  await deleteSpentTokenCuts()
    .catch((error: unknown) => failed('Deleting the access token cuts that are over failed', error));
  let due: { id: number }[];
  try {
    due = (await pool.query<{ id: number }>(
      `SELECT id FROM users WHERE deletion_requested_at <= now() - ${TERM_SQL} ORDER BY deletion_requested_at`,
    )).rows;
  } catch (error) {
    failed('Reading the accounts to erase failed', error);
    return;
  }
  let erased = 0;
  for (const { id } of due) {
    try {
      const { rowCount } = await pool.query(
        `DELETE FROM users WHERE id = $1 AND deletion_requested_at <= now() - ${TERM_SQL}`, [id],
      );
      erased += rowCount ?? 0;
    } catch (error) {
      failed(`Erasing the account of user id=${id} failed`, error);
    }
  }
  if (erased > 0) console.log(`🧹 Erased ${erased} account(s) ${ACCOUNT_DELETION_DAYS} days after their owners asked`);
}
