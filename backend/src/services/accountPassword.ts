/**
 * The password of an account that exists: the one place that changes it, and
 * the links that let a person who forgot it choose another (#640). A link is
 * what a sign-up's is (`signUpLinks.ts`, ADR-0310): a token in a letter, its
 * hash here, used up by the form it leads to and by nothing before that. The
 * one reader and writer of `password_reset_links`.
 */

import crypto from 'crypto';
import type { PoolClient } from 'pg';
import { PASSWORD_RESET_LINK_HOURS } from '@tyr/shared/auth';
import { inTransaction, pool } from '../db/index.js';
import type { PasswordResetLinksRow, UsersRow } from '../db/schema.generated.js';
import { cutAccessTokens } from './accessTokenCuts.js';
import { hashToken } from './authService.js';

/** What the letter to an address has to say. */
export type ResetAsked =
  | { readonly found: 'password'; readonly token: string }
  /** The account has no password, and signs in with this. */
  | { readonly found: 'provider'; readonly provider: UsersRow['auth_provider'] }
  | { readonly found: 'nobody' };

/**
 * Writes a link for the account at the address, where it has a password. It is
 * one statement whatever is found, with the token made first, so that the time
 * taken says as little as the answer does. Links written before stay good:
 * whoever asks again may not be the owner, and must not end the owner's. An
 * account that waits to be erased gets one as any other (ADR-0282 decision 5).
 */
export async function writeResetLink(email: string): Promise<ResetAsked> {
  const token = crypto.randomBytes(32).toString('hex');
  const { rows: [account] } = await pool.query<Pick<UsersRow, 'auth_provider'> & { has_password: boolean }>(
    `WITH account AS (
       SELECT id, auth_provider, password_hash IS NOT NULL AS has_password FROM users WHERE email = $2
     ), link AS (
       INSERT INTO password_reset_links (token_hash, user_id, expires_at)
       SELECT $1, id, now() + make_interval(hours => $3) FROM account WHERE has_password
     )
     SELECT auth_provider, has_password FROM account`,
    [hashToken(token), email.toLowerCase(), PASSWORD_RESET_LINK_HOURS],
  );
  if (!account) return { found: 'nobody' };
  return account.has_password ? { found: 'password', token } : { found: 'provider', provider: account.auth_provider };
}

/** The address of the account a link is for, or null for a link that is unknown, used or expired. It uses nothing up. */
export async function resetLinkEmail(token: string): Promise<string | null> {
  const { rows } = await pool.query<Pick<UsersRow, 'email'>>(
    `SELECT u.email FROM password_reset_links link JOIN users u ON u.id = link.user_id
      WHERE link.token_hash = $1 AND link.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0]?.email ?? null;
}

/**
 * Stores the password, revokes every refresh token of the account and deletes
 * every link sent to it. A sign-in checked against the old password starts no
 * session from then on (`createRefreshToken`), and cancels or carries out no
 * deletion (`accountDeletion.ts`). False, with nothing done, where `verifiedHash` is given
 * and the account no longer holds it.
 */
async function setPassword(client: PoolClient, userId: number, passwordHash: string, verifiedHash: string | null): Promise<boolean> {
  const { rowCount } = await client.query(
    'UPDATE users SET password_hash = $2 WHERE id = $1 AND ($3::text IS NULL OR password_hash = $3)',
    [userId, passwordHash, verifiedHash],
  );
  if (rowCount !== 1) return false;
  await client.query('DELETE FROM password_reset_links WHERE user_id = $1', [userId]);
  await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  return true;
}

/**
 * Changes a password whose holder has just given the one it replaces, which
 * hashes to `verifiedHash`. False where the account holds another by now: its
 * owner may have chosen it by a letter's link, to shut out whoever knew the old
 * one. The access tokens given out before work until they expire: the person
 * is signed in, and shown to know the password.
 */
export const changePasswordFrom = (userId: number, verifiedHash: string, passwordHash: string): Promise<boolean> =>
  inTransaction(client => setPassword(client, userId, passwordHash, verifiedHash));

/**
 * Uses a link up and changes the password of its account. False for a link that
 * is unknown, used or expired. It starts no session, and a deletion that was
 * asked for stands. Every access token of the account is refused from then on
 * as well: whoever forgot the password may be shutting somebody else out.
 */
export async function resetPasswordByLink(token: string, passwordHash: string): Promise<boolean> {
  const refuseTokens = await inTransaction(async (client) => {
    // The account's row first, as every change of a password takes it, so of two links used at once the
    // second waits. It then reads its link in a statement of its own, which sees that the first deleted it.
    await client.query(
      'SELECT id FROM users WHERE id = (SELECT user_id FROM password_reset_links WHERE token_hash = $1) FOR NO KEY UPDATE',
      [hashToken(token)],
    );
    const { rows: [link] } = await client.query<Pick<PasswordResetLinksRow, 'user_id'>>(
      'DELETE FROM password_reset_links WHERE token_hash = $1 AND expires_at > now() RETURNING user_id', [hashToken(token)],
    );
    if (!link || !await setPassword(client, link.user_id, passwordHash, null)) return null;
    return cutAccessTokens(client, link.user_id);
  });
  refuseTokens?.();
  return refuseTokens !== null;
}

/** Deletes the links nobody can use any more. */
export async function deleteExpiredResetLinks(): Promise<void> {
  await pool.query('DELETE FROM password_reset_links WHERE expires_at <= now()');
}
