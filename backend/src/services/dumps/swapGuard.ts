/**
 * A kept copy is swapped in only while no sync run or dry run reads it
 * (#2415). A run reads the copies as they stood when it started; a copy
 * swapped in under it would leave the run's first half and its second half
 * on two dumps. Two runs compared main against a branch (a calibration)
 * would then not stand on the same inputs either.
 *
 * The sides meet on one advisory lock, `SWAP_LOCK`:
 * - **a swap** takes it alone (`pg_try_advisory_lock`), and swaps only where
 *   no run is alive besides; otherwise it lets it go and waits;
 * - **a pass** holds it shared for as long as it runs (`holdCopiesForReading`,
 *   `syncPass.ts`), so no swap lands between one kind's run and the next's;
 * - **a run's start** takes it shared while it writes its log row and the dump
 *   dates of the copies it is about to read (`runInputs.ts`), so no run starts
 *   in the middle of a swap;
 * - **the steps after a run and the component search** hold it shared for as
 *   long as they read (`afterRun.ts`, `componentItemJob.ts`): they read the
 *   copies with no run's row alive;
 * - **a heavy job's start**, a dump build's or a geometry computation's, takes
 *   it alone the way a swap does, and starts only where no run is alive
 *   (`heavyJobs.ts`, #3285): the two would run the host out of memory together.
 *
 * A run outside a pass holds no lock once started: its row says it is alive,
 * while it is `running` and its progress was written in the last five minutes
 * (`syncProgressWriter.ts` writes it every 15 seconds at least). A row a
 * crashed process left `running` stops counting then, and a crashed pass's
 * lock goes with its connection.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';

/** The session lock a swap and a run's start both take: one key, the project's own. */
export const SWAP_LOCK = 2_415_001;

/** How often a waiting swap asks again whether the runs have ended. */
export const ASK_EVERY_MS = 30_000;

/** A run a swap waits for: its log, the source it fills, and whether it is a dry run. */
export interface AliveRun {
  logId: number;
  source: string;
  dryRun: boolean;
}

/** What a swap waits for: the runs alive, none while a pass between two of its kinds, a run's after-steps or the component search holds the copies. */
export interface RunsWait {
  runs: AliveRun[];
}

export interface QuietOptions {
  signal: AbortSignal;
  /**
   * Told what a swap waits for each time it asks, and null once it swaps, and
   * awaited: a build lets the host go while its swap waits for a run, and
   * takes it again on null, which comes holding the lock alone with no run
   * alive (`heavyJobs.ts`).
   */
  onWaitForRuns?: (wait: RunsWait | null) => void | Promise<void>;
  /** How often a waiting swap asks again; `ASK_EVERY_MS` unless a spec needs it shorter. */
  askEveryMs?: number;
}

/** The runs alive now, read on `client`. */
export async function aliveRuns(client: PoolClient): Promise<AliveRun[]> {
  const result = await client.query<{ id: number; name: string; mode: string }>(
    `SELECT l.id, s.name, l.mode
       FROM experience_sync_logs l JOIN experience_sources s ON s.id = l.source_id
      WHERE l.status = 'running' AND COALESCE(l.progress_at, l.started_at) > NOW() - interval '5 minutes'
      ORDER BY l.started_at`,
  );
  return result.rows.map(row => ({ logId: row.id, source: row.name, dryRun: row.mode === 'preview' }));
}

/** Let the lock go on `client`, and close the client where that fails: a session lock outlives its query. */
export async function unlock(client: PoolClient, shared: boolean): Promise<boolean> {
  const call = shared ? 'pg_advisory_unlock_shared' : 'pg_advisory_unlock';
  return client.query(`SELECT ${call}($1)`, [SWAP_LOCK]).then(() => true, () => false);
}

/**
 * Whether a pass, a run's after-steps or a swap holds the copies in this database now. A run's log row
 * closes before its after-steps begin, so the row alone does not say that the catalogue is at rest.
 */
export async function copiesAreHeld(client: Pick<PoolClient, 'query'>): Promise<boolean> {
  const { rows } = await client.query<{ held: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 AND granted AND classid = 0 AND objid::bigint = $1
                       AND database = (SELECT oid FROM pg_database WHERE datname = current_database())) AS held`,
    [SWAP_LOCK],
  );
  return rows[0]!.held;
}

/**
 * Hold the lock shared on a client of its own until the answer is called: what
 * a pass does for as long as it runs, so no swap lands between its kinds. A
 * swap under way is waited for first.
 */
export async function holdCopiesForReading(): Promise<() => Promise<void>> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock_shared($1)', [SWAP_LOCK]);
  } catch (error) {
    client.release(true);
    throw error;
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    client.release(!await unlock(client, true));
  };
}

/**
 * Run `work` holding the lock shared: a run's start, which waits for a swap
 * under way. `work` calls `discard` where it left the client unfit to go back
 * to the pool, such as a transaction whose ROLLBACK failed.
 */
export async function underReadLock<T>(work: (client: PoolClient, discard: (cause: Error) => void) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // False until the lock is let go: a lock query that rejected may still have
  // taken it, so that client never goes back to the pool.
  let unlocked = false;
  let broken: Error | undefined;
  try {
    await client.query('SELECT pg_advisory_lock_shared($1)', [SWAP_LOCK]);
    try {
      return await work(client, cause => { broken = cause; });
    } finally {
      unlocked = await unlock(client, true);
    }
  } finally {
    client.release(broken ?? !unlocked);
  }
}

/**
 * Swap in once no run reads the copies: `swap` runs holding the lock alone, so
 * no run starts and no pass goes on while it does. While a pass holds the lock
 * or a run is alive, the lock is let go and the swap asks again every 30
 * seconds; a cancel ends the wait with the cancel's own reason.
 */
export async function swapWhenNoRunReads<T>(options: QuietOptions, swap: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    for (;;) {
      options.signal.throwIfAborted();
      // A try that rejected may still have taken the lock: that client is not handed back.
      const taken = await client.query<{ taken: boolean }>('SELECT pg_try_advisory_lock($1) AS taken', [SWAP_LOCK])
        .catch((error: unknown) => { broken = true; throw error; });
      let runs: AliveRun[] = [];
      if (taken.rows[0]?.taken) {
        try {
          runs = await aliveRuns(client);
          if (runs.length === 0) {
            await options.onWaitForRuns?.(null);
            return await swap();
          }
        } finally {
          if (!await unlock(client, false)) broken = true;
        }
      } else {
        runs = await aliveRuns(client);
      }
      if (broken) throw new Error('The swap could not let its lock go, so it stops rather than hold it');
      await options.onWaitForRuns?.({ runs });
      await sleep(options.askEveryMs ?? ASK_EVERY_MS, undefined, { signal: options.signal }).catch((error: unknown) => {
        options.signal.throwIfAborted();
        throw error;
      });
    }
  } finally {
    client.release(broken);
  }
}

/** The runs named by source, with the verb: "the run of Public art (a dry run) ends". */
export function runsEnd(runs: readonly AliveRun[]): string {
  const named = runs.map(run => `${run.source}${run.dryRun ? ' (a dry run)' : ''}`);
  const list = named.length > 2 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named.join(' and ');
  return `the run of ${list} ${runs.length > 1 ? 'end' : 'ends'}`;
}

/** What a build waiting for runs says on its row: which runs, by source, or the work that holds the copies with no run alive. */
export function waitWords(runs: readonly AliveRun[]): string {
  if (runs.length === 0) return 'Waiting to swap in until the sync work reading the copies ends: a run reads the copy as it started';
  return `Waiting to swap in until ${runsEnd(runs)}: a run reads the copy as it started`;
}
