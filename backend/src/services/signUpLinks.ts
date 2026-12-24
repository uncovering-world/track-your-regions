/**
 * A sign-up before there is an account (#3408, ADR-0310): an address somebody
 * asked with, and a hash of the link sent to it. The account is made here too,
 * by whoever opens the link and with the name and password they choose, so none
 * exists whose address nobody proved. The one reader and writer of
 * `sign_up_links`.
 */

import crypto from 'crypto';
import { SIGN_UP_LINK_HOURS } from '@tyr/shared/auth';
import { inTransaction, pool } from '../db/index.js';
import type { SignUpLinksRow } from '../db/schema.generated.js';
import { loggedError } from '../middleware/loggedError.js';
import type { User } from '../types/auth.js';
import { maybePromoteToAdmin } from './adminBootstrap.js';
import { createUser, findUserById, hashToken } from './authService.js';

/**
 * Writes a link for the address and answers its token, or null where an
 * account holds the address and nothing is written. It is one statement
 * either way, with the token made first, so that the time taken says as little
 * as the answer does. Links written before stay good: whoever asks again may
 * not be the address's owner, and must not end the link its owner holds.
 */
export async function writeSignUpLink(email: string): Promise<string | null> {
  const token = crypto.randomBytes(32).toString('hex');
  const { rowCount } = await pool.query(
    `INSERT INTO sign_up_links (token_hash, email, expires_at)
     SELECT $1, $2::varchar, now() + make_interval(hours => $3)
      WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = $2::varchar)`,
    [hashToken(token), email.toLowerCase(), SIGN_UP_LINK_HOURS],
  );
  return rowCount === 1 ? token : null;
}

/** The address a link was sent to, or null for a link that is unknown, used or expired. It uses nothing up. */
export async function signUpLinkEmail(token: string): Promise<string | null> {
  const { rows } = await pool.query<Pick<SignUpLinksRow, 'email'>>(
    'SELECT email FROM sign_up_links WHERE token_hash = $1 AND expires_at > now()', [hashToken(token)],
  );
  return rows[0]?.email ?? null;
}

/** What a link came to: the account it made, or why it made none. */
export type SignUpFinished =
  | { readonly user: User }
  | { readonly refused: 'dead link' | 'address taken' };

const addressTaken = (error: unknown): boolean => {
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === '23505' && constraint === 'users_email_key';
};

/**
 * Makes the account the link stands for, in one transaction with the end of
 * every link to its address. The links are locked in one order first, so of two
 * requests for one address, by one link or by two, the second waits and then
 * finds its link gone. An account made meanwhile by a provider's sign-in
 * refuses this one, and the link stays as it was.
 */
export async function finishSignUp(
  { token, displayName, passwordHash }: { token: string; displayName: string; passwordHash: string },
): Promise<SignUpFinished> {
  let user: User | null;
  try {
    user = await inTransaction(async (client) => {
      const { rows } = await client.query<Pick<SignUpLinksRow, 'email'>>(
        `WITH held AS (
           SELECT token_hash FROM sign_up_links
            WHERE email = (SELECT email FROM sign_up_links WHERE token_hash = $1 AND expires_at > now())
            ORDER BY token_hash FOR UPDATE
         )
         DELETE FROM sign_up_links link USING held
          WHERE link.token_hash = held.token_hash AND $1 IN (SELECT token_hash FROM held)
          RETURNING link.email`,
        [hashToken(token)],
      );
      return rows[0] ? createUser({ email: rows[0].email, displayName, passwordHash, authProvider: 'local' }, client) : null;
    });
  } catch (error) {
    if (addressTaken(error)) return { refused: 'address taken' };
    throw error;
  }
  return user ? { user: await asPromoted(user) } : { refused: 'dead link' };
}

/** The new account with the role it holds now, which the first admin's rule may have raised (`adminBootstrap.ts`). */
async function asPromoted(user: User): Promise<User> {
  try {
    const promoted = await maybePromoteToAdmin(user.id, user.email!, true);
    return (promoted ? await findUserById(user.id) : null) ?? user;
  } catch (error) {
    console.error('Admin promotion failed after a sign-up (continuing):', loggedError(error));
    return user;
  }
}

/** Deletes the links nobody can use any more, and with them the addresses of sign-ups nobody finished. */
export async function deleteExpiredSignUpLinks(): Promise<void> {
  await pool.query('DELETE FROM sign_up_links WHERE expires_at <= now()');
}
