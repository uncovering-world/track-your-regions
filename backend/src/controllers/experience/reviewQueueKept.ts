/**
 * The review queue's keys as an admin sees them, kept between reads (#2728,
 * ADR-0262).
 *
 * Building the union of every open question took two thirds of the review
 * page's read: 296–394 ms of about 450 on the development catalogue on
 * 2026-12-16. The keys are kept in `review_queue_admin_keys`, and a write to
 * any table the union reads marks them stale (`review_queue_dirty`,
 * `db/init/14-review-queue.sql`). The first admin read after such a write
 * builds them again here, from the same union, and every read until the next
 * write takes them as they stand.
 *
 * The rebuild reads the marks, the union and the keys in one snapshot
 * (REPEATABLE READ) and deletes only the marks that snapshot sees: a write that
 * commits while the union is read leaves its mark, and the next read builds
 * again. Two readers that find the keys stale at once build them once: the
 * second waits on the lock and finds no mark left.
 */

import { pool, rollbackQuietly } from '../../db/index.js';
import type { PoolClient } from 'pg';

/** The table the admin's kept keys are read from. */
export const KEPT_KEYS = 'review_queue_admin_keys';

/** The lock one rebuild holds at a time: a fixed key of this module's own. */
const REBUILD_LOCK = 2728_0001;

const STALE_SQL = 'SELECT EXISTS (SELECT 1 FROM review_queue_dirty) AS stale';


/**
 * Mark the kept keys stale at startup. The keys depend on the union's SQL as well as on the
 * tables it reads, and a deploy that changes only a predicate or adds a kind writes no table,
 * so every process that may serve a new union marks them before its first read.
 */
export async function markKeptKeysStale(): Promise<void> {
  await pool.query('INSERT INTO review_queue_dirty DEFAULT VALUES');
}
/** Release the rebuild's lock; the error where it failed, so the connection holding it is destroyed. */
async function unlockQuietly(client: PoolClient): Promise<Error | undefined> {
  try {
    await client.query('SELECT pg_advisory_unlock($1)', [REBUILD_LOCK]);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * The kept keys, built again from `build`'s statement where a write marked
 * them stale; nothing where none did.
 */
export async function freshAdminKeys(build: () => { sql: string; params: unknown[] }): Promise<void> {
  const { rows } = await pool.query<{ stale: boolean }>(STALE_SQL);
  if (!rows[0]?.stale) return;
  const client = await pool.connect();
  // A client whose ROLLBACK failed too is destroyed, not pooled.
  let unusable: Error | undefined;
  try {
    // Taken before the transaction begins, so the snapshot is the one after
    // the lock: a reader that waited on another's rebuild sees its keys.
    await client.query('SELECT pg_advisory_lock($1)', [REBUILD_LOCK]);
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      const again = await client.query<{ stale: boolean }>(STALE_SQL);
      if (again.rows[0]?.stale) {
        const { sql, params } = build();
        await client.query('DELETE FROM review_queue_dirty');
        await client.query(`DELETE FROM ${KEPT_KEYS}`);
        await client.query(`INSERT INTO ${KEPT_KEYS} (kind, rank, id, name, source_ids, run_id, asked_at, subs) ${sql}`, params);
      }
      await client.query('COMMIT');
    } catch (err) {
      unusable = await rollbackQuietly(client);
      throw err;
    } finally {
      if (!unusable) unusable = await unlockQuietly(client);
    }
  } finally {
    // A destroyed connection's session lock goes with it.
    client.release(unusable);
  }
}
