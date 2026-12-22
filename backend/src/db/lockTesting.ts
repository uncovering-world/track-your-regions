/** What a database spec holds two sessions against each other with; `*.db.test.ts` only. */

import type { PoolClient } from 'pg';
import { pool } from './index.js';

/** Runs `beside` while `held` keeps its transaction open, and commits `held` once `beside` waits for it, or has not after two seconds. */
export async function whileHeld<T>(held: (client: PoolClient) => Promise<unknown>, beside: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // Until the commit the client is destroyed rather than pooled, so a failure here leaves no lock behind to hang the cleanup.
  let unusable: Error | undefined = new Error('whileHeld: the transaction is still open');
  try {
    await client.query('BEGIN');
    await held(client);
    const { rows: [{ pid }] } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    const running = beside();
    running.catch(() => {});
    for (let i = 0; i < 40; i += 1) {
      const { rowCount } = await pool.query('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]);
      if (rowCount) break;
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    await client.query('COMMIT');
    unusable = undefined;
    return await running;
  } finally {
    client.release(unusable);
  }
}
