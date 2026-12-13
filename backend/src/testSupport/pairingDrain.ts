/**
 * The near-places pairing drain held off a database spec's places (#3004,
 * #2992). The test stack runs the backend beside the specs, and the backend
 * drains pairing at start and every few minutes (`bootWriters.ts`). A drain
 * that falls inside a spec finds the fixture's places near each other and
 * writes or takes away their pairs itself: a pair the spec deleted comes back
 * before the spec proposes it again, and a group loses the pairs that made its
 * card the place the spec expects. A spec holds the drain's session key
 * (`PAIRING_LOCK`, 1, which no writer takes) for its file, so a drain waits
 * until the file is done.
 */
import type { PoolClient } from 'pg';
import { pool } from '../db/index.js';
import { PAIRING_LOCK } from '../db/locks.js';

export interface PairingDrainHold {
  /**
   * Runs a drain of the spec's own with the key let go, since the key is a
   * session's and the drain takes it on a connection of its own; taken again
   * after it. A drain of the stack's that takes the key meanwhile does what
   * the spec's own drain would.
   */
  ownDrain<T>(drain: () => Promise<T>): Promise<T>;
  /** Lets the key go and gives the connection back, once the file is done. */
  release(): Promise<void>;
}

export async function holdPairingDrain(): Promise<PairingDrainHold> {
  const client: PoolClient = await pool.connect();
  const take = () => client.query('SELECT pg_advisory_lock($1, 1)', [PAIRING_LOCK]);
  const letGo = () => client.query('SELECT pg_advisory_unlock($1, 1)', [PAIRING_LOCK]);
  try {
    await take();
  } catch (error) {
    client.release(error as Error);
    throw error;
  }
  return {
    async ownDrain(drain) {
      await letGo();
      try {
        return await drain();
      } finally {
        await take();
      }
    },
    async release() {
      try {
        await letGo();
      } catch (error) {
        // A connection that could not let the key go is destroyed, which ends its session and the key with it.
        client.release(error as Error);
        throw error;
      }
      client.release();
    },
  };
}
