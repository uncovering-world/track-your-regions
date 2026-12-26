/**
 * The transaction a run writes one place in, and a trial run's (ADR-0020
 * decision 4): a trial run writes as the run does and takes it back, so what
 * the database refuses, a CHECK, a unique key or a trigger, is refused in
 * both with the same reason.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';

/**
 * Run `work` in one transaction on a client of its own: committed, or on a
 * `dryRun` rolled back once every constraint has been asked. The constraints
 * and triggers that wait for the commit are run by `SET CONSTRAINTS ALL
 * IMMEDIATE`, since a rolled-back transaction never reaches them. A sequence
 * is not rolled back: a trial run leaves gaps in the ids.
 */
export async function inRunTransaction<T>(dryRun: boolean, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const outcome = await work(client);
    if (dryRun) await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    return outcome;
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled: it
    // would otherwise carry an open transaction into the next request.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
