import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { databasesAtWork, HostBusy, jobsAtWork, startWhenHostIsFree, type HostHold, type HostWait, type StartOptions } from './heavyJobs.js';
import { openRunLog } from './runInputs.js';
import { holdCopiesForReading, swapWhenNoRunReads, type RunsWait } from './swapGuard.js';

/**
 * Two heavy jobs never meet on the host, against PostgreSQL (#3285): a build
 * does not start while a run is alive or a pass holds the copies, a run's
 * start writes no row while a build or a computation works, and a pass that
 * waits for a build starts once the build's swap waits for the pass. The runs
 * are log rows of UNESCO's source, the build and the computation ledger rows,
 * all written by the case at pinned ids and deleted before and after it.
 */

let UNESCO = 0;
let VIEW = 0;
const RUN = 9_328_501;
const STARTED_RUN = 9_328_502;
const BUILD = 9_328_501;
const COMPUTATION = 9_328_501;
const LAYER = { kind: 'build' as const, id: BUILD };

const clear = async () => {
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [[RUN, STARTED_RUN]]);
  await pool.query('DELETE FROM dump_builds WHERE id = $1', [BUILD]);
  await pool.query('DELETE FROM geometry_computations WHERE id = $1', [COMPUTATION]);
};
beforeAll(async () => {
  UNESCO = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'")).rows[0].id;
  VIEW = (await pool.query<{ id: number }>('SELECT id FROM world_views ORDER BY id LIMIT 1')).rows[0].id;
});
beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO dump_builds (id, dump, mode, status, request, runner, started_at, heartbeat_at)
     VALUES ($1, 'osm-planet', 'local', 'running', '{"kind":"keep"}', 'worker:heavy-jobs', NOW(), NOW())`,
    [BUILD],
  );
});
afterAll(async () => {
  await clear();
  await pool.end();
});

/** A run alive now, at `RUN`. */
async function run(): Promise<number> {
  await pool.query(
    `INSERT INTO experience_sync_logs (id, source_id, status, status_message, progress_at) VALUES ($2, $1, 'running', 'heavy jobs fixture', NOW())`,
    [UNESCO, RUN],
  );
  return RUN;
}

const end = (id: number) => pool.query("UPDATE experience_sync_logs SET status = 'success', completed_at = NOW() WHERE id = $1", [id]);

/** A run's start, as `createSyncLog` writes it, at `STARTED_RUN`. */
const startRun = () => openRunLog(async client => {
  const result = await client.query<{ id: number }>(
    "INSERT INTO experience_sync_logs (id, source_id, status, status_message) VALUES ($2, $1, 'running', 'heavy jobs fixture') RETURNING id",
    [UNESCO, STARTED_RUN],
  );
  return result.rows[0].id;
});

/** The jobs at work, read on a client of their own. */
async function atWork() {
  const client = await pool.connect();
  try {
    return await jobsAtWork(client);
  } finally {
    client.release();
  }
}

/** A start's options with memory above its floor, asking again every 10 ms; each wait is handed to `onWait`, which cancels it unless told otherwise. */
function startOptions(onWait: (wait: HostWait, controller: AbortController) => Promise<void> | void = (_wait, controller) => controller.abort(new Error('Cancelled.'))) {
  const controller = new AbortController();
  const told: Array<HostWait | null> = [];
  const options: StartOptions = {
    signal: controller.signal, floor: 1, askEveryMs: 10, memAvailable: async () => 2,
    onWait: wait => {
      told.push(wait);
      if (wait) void onWait(wait, controller);
    },
  };
  return { options, told };
}

describe('a heavy job and the runs (#3285)', () => {
  it('starts no build while a run is alive, says which, and starts it once the run has ended', async () => {
    const id = await run();
    const { options, told } = startOptions(async () => { await end(id); });
    const hold = await startWhenHostIsFree(LAYER, options);
    try {
      // The run's end lands between two asks, or after a few.
      expect(told[0]).toEqual({ runs: [{ logId: id, source: expect.any(String), dryRun: false }] });
      expect(told.at(-1)).toBeNull();
      expect(await atWork()).toEqual([{ kind: 'build', id: BUILD, name: 'osm-planet' }]);
    } finally {
      await hold.release();
    }
  });

  it('is seen from any database of the server while it works, and no longer once it has ended (#3459)', async () => {
    const { rows: [here] } = await pool.query<{ name: string }>('SELECT current_database() AS name');
    const hold = await startWhenHostIsFree(LAYER, startOptions().options);
    try {
      expect(await databasesAtWork()).toContain(here!.name);
    } finally {
      await hold.release();
    }
    await expect.poll(databasesAtWork).not.toContain(here!.name);
  });

  it('starts no build while a pass holds the copies between two of its kinds', async () => {
    const releasePass = await holdCopiesForReading();
    const { options, told } = startOptions();
    await expect(startWhenHostIsFree(LAYER, options)).rejects.toThrow('Cancelled.');
    expect(told).toEqual([{ runs: [] }]);
    expect(await atWork()).toEqual([]);
    await releasePass();
  });

  it("writes no run's row while a build works, names it by its copy, and lets the run start once the build has ended", async () => {
    const hold = await startWhenHostIsFree(LAYER, startOptions().options);
    const refused = await startRun().catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(HostBusy);
    expect((refused as HostBusy).jobs).toEqual([{ kind: 'build', id: BUILD, name: 'OpenStreetMap layer' }]);
    expect((await pool.query('SELECT 1 FROM experience_sync_logs WHERE id = $1', [STARTED_RUN])).rowCount).toBe(0);
    // Its client closed, as a crashed worker's is: the lock goes with the connection.
    await hold.release();
    expect(await atWork()).toEqual([]);
    expect(await startRun()).toBe(STARTED_RUN);
  });

  it("writes no run's row while a geometry computation works, named by its world view", async () => {
    await pool.query("INSERT INTO geometry_computations (id, world_view_id, status) VALUES ($1, $2, 'success')", [COMPUTATION, VIEW]);
    const view = (await pool.query<{ name: string }>('SELECT name FROM world_views WHERE id = $1', [VIEW])).rows[0].name;
    const hold = await startWhenHostIsFree({ kind: 'computation', id: COMPUTATION }, startOptions().options);
    try {
      await expect(startRun()).rejects.toThrow(`${view} (a geometry computation)`);
    } finally {
      await hold.release();
    }
  });

  it("starts a pass waiting for a build once the build's swap waits for the pass, which the swap then waits for", async () => {
    const hold: HostHold = await startWhenHostIsFree(LAYER, startOptions().options);
    const releasePass = await holdCopiesForReading();
    try {
      // The pass's first kind waits for the build.
      await expect(startRun()).rejects.toBeInstanceOf(HostBusy);
      // The build's swap finds the pass holding the copies, and lets the host go while it waits.
      const swapping = new AbortController();
      const told: Array<RunsWait | null> = [];
      let started: number | null = null;
      let swapped = false;
      await expect(swapWhenNoRunReads({
        signal: swapping.signal,
        askEveryMs: 10,
        onWaitForRuns: async wait => {
          told.push(wait);
          if (!wait) return hold.retake();
          await hold.letGo();
          // The pass's kind starts now, and the swap goes on waiting for it.
          started ??= await startRun();
          if (told.length > 1) swapping.abort(new Error('Cancelled.'));
        },
      }, async () => { swapped = true; })).rejects.toThrow('Cancelled.');
      expect(started).toBe(STARTED_RUN);
      expect(swapped).toBe(false);
      expect(told).toEqual([{ runs: [] }, { runs: [{ logId: STARTED_RUN, source: expect.any(String), dryRun: false }] }]);
      expect(await atWork()).toEqual([]);
    } finally {
      await releasePass();
      await hold.release();
    }
  });
});
