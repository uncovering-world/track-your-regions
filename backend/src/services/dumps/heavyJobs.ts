/**
 * Two heavy jobs never meet on the host (#3285, ADR-0276). A dump build or a
 * world view's geometry computation does not start while a sync run, a dry
 * run or a pass is alive, and a run does not start while one of them works.
 * On 2026-12-21 a places pass and the OpenStreetMap layer's cut ran together,
 * and the host thrashed for nine hours.
 *
 * The two sides meet on the swap lock (`swapGuard.ts`), and whoever holds
 * first goes on while the other waits:
 * - **a heavy job's start** takes the swap lock alone, as a swap does. Where
 *   no run is alive besides, it takes its own work lock (`BUILD_AT_WORK` or
 *   `COMPUTATION_AT_WORK`, with its row's id) on a client it keeps, and lets
 *   the swap lock go. While a pass holds the copies, or a run is alive, it
 *   lets the swap lock go and asks again;
 * - **a run's start** holds the swap lock shared while it writes its log row
 *   (`openRunLog`, `runInputs.ts`). It writes none while a work lock is held,
 *   and its card waits and asks again (`openWhenHostIsFree`).
 *
 * A build lets its work lock go while its swap waits for a run, since a pass
 * waiting for the build to end would otherwise hold that swap back for good.
 * It takes the lock again when the swap comes, holding the swap lock alone
 * with no run alive (`retake`), as readership's build goes on to its next
 * month. A work lock goes with its client's connection, so a worker that
 * crashed holds none.
 *
 * Before the swap lock, a job waits while the host has less memory available
 * than the job's floor (`hostMemory.ts`).
 */

import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { hostMemAvailable } from './hostMemory.js';
import { sizeWords } from './read.js';
import { aliveRuns, runsEnd, SWAP_LOCK, unlock, type AliveRun } from './swapGuard.js';

/** The work lock a running build holds, `pg_advisory_lock(BUILD_AT_WORK, <build id>)`. */
export const BUILD_AT_WORK = 3_285_001;
/** The work lock a running geometry computation holds, `pg_advisory_lock(COMPUTATION_AT_WORK, <computation id>)`. */
export const COMPUTATION_AT_WORK = 3_285_002;

/** How often a waiting job asks again. */
const ASK_EVERY_MS = 30_000;

/** A heavy job, by its ledger row. */
export interface HeavyJob {
  kind: 'build' | 'computation';
  id: number;
}

/** A job at work as a run waiting to start reads it: a build by its dump's key, a computation by its world view's name. */
export interface JobAtWork extends HeavyJob {
  name: string;
}

/** What a heavy job waits for: the runs alive (none while a pass, a run's after-steps or a swap hold the lock), or memory. */
export type HostWait = { runs: AliveRun[] } | { memory: { available: number; floor: number } };

export interface StartOptions {
  signal: AbortSignal;
  /** The bytes of memory the host must have available (`hostMemory.ts`). */
  floor: number;
  /** Told what the job waits for each time it asks, and null once it starts. */
  onWait: (wait: HostWait | null) => void;
  /** How often a waiting job asks again; `ASK_EVERY_MS` unless a spec needs it shorter. */
  askEveryMs?: number;
  /** The host's available memory; `/proc/meminfo` unless a spec says otherwise. */
  memAvailable?: () => Promise<number | null>;
}

/** The work lock a job holds from its start to its end. */
export interface HostHold {
  /** Let the work lock go while the job waits for a run to end. */
  letGo(): Promise<void>;
  /** Take it again: only while holding the swap lock alone with no run alive. */
  retake(): Promise<void>;
  /** Let it go for good, and close its client. */
  release(): Promise<void>;
}

/** A run's start refused while a heavy job works; its message is what the run's card says. */
export class HostBusy extends Error {
  constructor(readonly jobs: readonly JobAtWork[]) {
    super(busyWords(jobs));
  }
}

const PREFIX = '[Heavy jobs]';

const keyOf = (job: HeavyJob): [number, number] => [job.kind === 'build' ? BUILD_AT_WORK : COMPUTATION_AT_WORK, job.id];

/**
 * The heavy jobs at work, read from the locks they hold in this database, with
 * their names from their rows. A lock is the truth: a crashed worker's lock is
 * gone with its connection, and a job waiting to start holds none.
 */
export async function jobsAtWork(client: PoolClient): Promise<JobAtWork[]> {
  const result = await client.query<{ class: string; id: string; name: string | null }>(
    `SELECT l.classid::bigint AS class, l.objid::bigint AS id, COALESCE(b.dump, v.name) AS name
       FROM pg_locks l
       LEFT JOIN dump_builds b ON l.classid::bigint = $1 AND b.id = l.objid::bigint
       LEFT JOIN geometry_computations c ON l.classid::bigint = $2 AND c.id = l.objid::bigint
       LEFT JOIN world_views v ON v.id = c.world_view_id
      WHERE l.locktype = 'advisory' AND l.objsubid = 2 AND l.granted
        AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
        AND l.classid::bigint IN ($1, $2)
      ORDER BY 1, 2`,
    [BUILD_AT_WORK, COMPUTATION_AT_WORK],
  );
  return result.rows.map(row => {
    const id = Number(row.id);
    const kind = Number(row.class) === BUILD_AT_WORK ? 'build' : 'computation';
    return { kind, id, name: row.name ?? `${kind} ${id}` };
  });
}

/**
 * The databases of this server where a heavy job is at work. A lock belongs to one database, so a run
 * on a branch's copy never meets the stand's jobs by `jobsAtWork`, though both share the host.
 */
export async function databasesAtWork(): Promise<string[]> {
  const { rows } = await pool.query<{ datname: string }>(
    `SELECT DISTINCT d.datname FROM pg_locks l JOIN pg_database d ON d.oid = l.database
      WHERE l.locktype = 'advisory' AND l.objsubid = 2 AND l.granted AND l.classid::bigint IN ($1, $2)
      ORDER BY 1`,
    [BUILD_AT_WORK, COMPUTATION_AT_WORK],
  );
  return rows.map(row => row.datname);
}

/** What a run waiting for heavy jobs says on its card, a build named by its copy's title. */
export function busyWords(jobs: readonly JobAtWork[]): string {
  const named = jobs.map(job => `${job.name} (${job.kind === 'build' ? 'a build' : 'a geometry computation'})`);
  return `Waiting to start until the dump worker finishes: ${named.join(', ')}`;
}

/**
 * What a heavy job waiting to start says on its row. `detailed` false where
 * the row is read by anyone: it names no run and none of the host's figures.
 */
export function startWaitWords(wait: HostWait, detailed: boolean): string {
  if ('memory' in wait) {
    if (!detailed) return 'Waiting to start until the host has enough memory available';
    return `Waiting to start until the host has ${sizeWords(wait.memory.floor)} of memory available. It has ${sizeWords(wait.memory.available)} now`;
  }
  if (wait.runs.length === 0 || !detailed) return 'Waiting to start until the sync work under way ends';
  return `Waiting to start until ${runsEnd(wait.runs)}`;
}

/**
 * Ask once whether `job` may start, on `client`: null where it took its work
 * lock, else what it waits for. The swap lock is let go either way.
 */
async function tryToStart(client: PoolClient, job: HeavyJob, options: StartOptions): Promise<HostWait | null> {
  const available = await (options.memAvailable ?? hostMemAvailable)();
  if (available !== null && available < options.floor) return { memory: { available, floor: options.floor } };
  const taken = await client.query<{ taken: boolean }>('SELECT pg_try_advisory_lock($1) AS taken', [SWAP_LOCK]);
  if (!taken.rows[0]?.taken) return { runs: await aliveRuns(client) };
  try {
    const runs = await aliveRuns(client);
    if (runs.length > 0) return { runs };
    await client.query('SELECT pg_advisory_lock($1, $2)', keyOf(job));
    return null;
  } finally {
    if (!await unlock(client, false)) throw new Error('The job could not let the swap lock go, so it stops rather than hold it');
  }
}

/** The hold of `job`'s work lock on `client`, which it keeps until `release`. */
function holdOn(client: PoolClient, job: HeavyJob): HostHold {
  let held = true;
  let released = false;
  return {
    async letGo() {
      if (!held || released) return;
      await client.query('SELECT pg_advisory_unlock($1, $2)', keyOf(job));
      held = false;
      console.log('%s The %s %d lets the host go while it waits to swap in', PREFIX, job.kind, job.id);
    },
    async retake() {
      if (held || released) return;
      await client.query('SELECT pg_advisory_lock($1, $2)', keyOf(job));
      held = true;
    },
    async release() {
      if (released) return;
      released = true;
      // Closed rather than handed back: its locks go with the connection, whatever was let go.
      client.release(true);
    },
  };
}

/**
 * Start `job` once the host is free of runs and holds its floor of memory,
 * answering the work lock it holds until `release`. While it waits, it asks
 * again every 30 seconds, says why through `onWait`, and in the log each time
 * that changes; a cancel ends the wait with the cancel's own reason.
 */
export async function startWhenHostIsFree(job: HeavyJob, options: StartOptions): Promise<HostHold> {
  const client = await pool.connect();
  // What the log last said the job waits for: memory as one reason, since the host's figure moves with every ask.
  let said = '';
  try {
    for (;;) {
      options.signal.throwIfAborted();
      const wait = await tryToStart(client, job, options);
      if (!wait) {
        options.onWait(null);
        return holdOn(client, job);
      }
      options.onWait(wait);
      const reason = 'memory' in wait ? 'memory' : startWaitWords(wait, true);
      if (reason !== said) console.log('%s The %s %d waits: %s', PREFIX, job.kind, job.id, startWaitWords(wait, true));
      said = reason;
      await sleep(options.askEveryMs ?? ASK_EVERY_MS, undefined, { signal: options.signal }).catch((error: unknown) => {
        options.signal.throwIfAborted();
        throw error;
      });
    }
  } catch (error) {
    // A lock query that rejected may still have taken its lock: the client is closed, not handed back.
    client.release(true);
    throw error;
  }
}
