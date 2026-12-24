/**
 * Ending at once every access token an account was given (#1176, ADR-0282): a
 * token is valid for its minutes whatever the database says, so the server
 * refuses the account's tokens issued up to a moment, its cut. A request to
 * delete the account makes one, and so does a forgotten password replaced by a
 * letter's link (#640). It asks its
 * memory (`refuseTokensIssuedBefore`), and `access_token_cuts` keeps the same
 * for its next start. The one reader and writer of that table.
 */

import type { PoolClient } from 'pg';
import { pool } from '../db/index.js';
import type { AccessTokenCutsRow } from '../db/schema.generated.js';
import { ACCESS_TOKEN_MINUTES, refuseTokensIssuedBefore } from './authService.js';

/**
 * Writes the account's cut in the caller's transaction, which holds the
 * account's row by now: a token issued later belongs to a session that finds
 * what the transaction did. Answers what makes the running server refuse them,
 * for the caller to call once it has committed: one that is rolled back leaves
 * the person signed in.
 */
export async function cutAccessTokens(client: PoolClient, userId: number): Promise<() => void> {
  const cut = new Date();
  await client.query(
    `INSERT INTO access_token_cuts (user_id, cut_at) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET cut_at = EXCLUDED.cut_at`,
    [userId, cut],
  );
  return () => refuseTokensIssuedBefore(userId, cut.getTime());
}

/** The moment every access token still alive was issued after. */
const oldestLivingToken = (): Date => new Date(Date.now() - ACCESS_TOKEN_MINUTES * 60_000);

/** Deletes the cuts no living token is older than. */
export async function deleteSpentTokenCuts(): Promise<void> {
  await pool.query('DELETE FROM access_token_cuts WHERE cut_at <= $1', [oldestLivingToken()]);
}

/**
 * The cuts this process's memory held before it restarted: an access token
 * outlives a restart, and the account it names may be erased by then, so each
 * is read as it was written. Read before the server listens.
 */
export async function restoreTokenCuts(): Promise<void> {
  const { rows } = await pool.query<AccessTokenCutsRow>(
    'SELECT user_id, cut_at FROM access_token_cuts WHERE cut_at > $1', [oldestLivingToken()],
  );
  for (const { user_id, cut_at } of rows) refuseTokensIssuedBefore(user_id, cut_at.getTime());
}
