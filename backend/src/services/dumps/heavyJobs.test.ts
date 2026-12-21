import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A heavy job's start (#3285), with the pool mocked: it waits while the host
 * has less memory than its floor, while a pass holds the copies and while a
 * run is alive, letting the swap lock go each time it took it, and takes its
 * work lock once none of them holds; a cancel ends the wait with its own
 * reason. `heavyJobs.db.test.ts` holds the same against PostgreSQL.
 */

const db = vi.hoisted(() => {
  const taken: boolean[] = [];
  const alive: Array<Array<{ id: number; name: string; mode: string }>> = [];
  const calls: string[] = [];
  const release = vi.fn();
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const call = /pg_\w+/.exec(sql)?.[0];
      if (call && call !== 'pg_locks') calls.push(`${call}(${params.join(', ')})`);
      if (call === 'pg_try_advisory_lock') return { rows: [{ taken: taken.shift() ?? true }] };
      if (sql.includes('FROM experience_sync_logs')) return { rows: alive.shift() ?? [] };
      return { rows: [] };
    }),
    release,
  };
  return { taken, alive, calls, release, client };
});
vi.mock('../../db/index.js', () => ({ pool: { connect: vi.fn(async () => db.client) } }));

const { BUILD_AT_WORK, busyWords, COMPUTATION_AT_WORK, startWaitWords, startWhenHostIsFree } = await import('./heavyJobs.js');
const { SWAP_LOCK } = await import('./swapGuard.js');

const GB = 1024 ** 3;
const BUILD = { kind: 'build' as const, id: 12 };
const RUN = { id: 169, name: 'Monuments & memorials', mode: 'live' };

beforeEach(() => {
  db.taken.length = 0;
  db.alive.length = 0;
  db.calls.length = 0;
  db.release.mockClear();
});

/** A start's options with the host's memory as given, ask by ask, and what it was told. */
function options(memory: Array<number | null> = [], signal = new AbortController().signal) {
  const told: unknown[] = [];
  return {
    told,
    options: {
      signal, floor: 12 * GB, askEveryMs: 1,
      onWait: (wait: unknown) => told.push(wait),
      memAvailable: async () => (memory.length ? memory.shift()! : 20 * GB),
    },
  };
}

describe("a heavy job's start (#3285)", () => {
  it('waits while a pass holds the copies or a run is alive, and takes its work lock once neither does', async () => {
    // A pass holds the lock; then the lock is free but a run is alive; then both have ended.
    db.taken.push(false, true, true);
    db.alive.push([], [RUN], []);
    const { options: start, told } = options();
    await startWhenHostIsFree(BUILD, start);
    expect(told).toEqual([{ runs: [] }, { runs: [{ logId: 169, source: 'Monuments & memorials', dryRun: false }] }, null]);
    expect(db.calls).toEqual([
      `pg_try_advisory_lock(${SWAP_LOCK})`,
      `pg_try_advisory_lock(${SWAP_LOCK})`, `pg_advisory_unlock(${SWAP_LOCK})`,
      `pg_try_advisory_lock(${SWAP_LOCK})`, `pg_advisory_lock(${BUILD_AT_WORK}, 12)`, `pg_advisory_unlock(${SWAP_LOCK})`,
    ]);
    expect(db.release).not.toHaveBeenCalled();
  });

  it('waits while the host has less memory than its floor, asking nothing of the runs meanwhile', async () => {
    const { options: start, told } = options([8 * GB, 11.9 * GB, 12 * GB]);
    await startWhenHostIsFree({ kind: 'computation', id: 3 }, start);
    expect(told).toEqual([
      { memory: { available: 8 * GB, floor: 12 * GB } }, { memory: { available: 11.9 * GB, floor: 12 * GB } }, null,
    ]);
    expect(db.calls).toEqual([`pg_try_advisory_lock(${SWAP_LOCK})`, `pg_advisory_lock(${COMPUTATION_AT_WORK}, 3)`, `pg_advisory_unlock(${SWAP_LOCK})`]);
  });

  it('logs what it waits for only when that changes, not at every ask', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    db.taken.push(false, false, true, true);
    db.alive.push([], [], [RUN], []);
    await startWhenHostIsFree(BUILD, options([8 * GB, 9 * GB]).options);
    expect(log.mock.calls.map(call => call.slice(4))).toEqual([
      ['Waiting to start until the host has 12.0 GB of memory available. It has 8.0 GB now'],
      ['Waiting to start until the sync work under way ends'],
      ['Waiting to start until the run of Monuments & memorials ends'],
    ]);
    log.mockRestore();
  });

  it('starts where the host does not say how much memory it has', async () => {
    const { options: start, told } = options([null]);
    await startWhenHostIsFree(BUILD, start);
    expect(told).toEqual([null]);
  });

  it("ends a wait with the cancel's own reason, holding nothing, and closes its client", async () => {
    db.taken.push(false);
    const controller = new AbortController();
    const { options: start } = options([], controller.signal);
    const waiting = startWhenHostIsFree(BUILD, { ...start, askEveryMs: 60_000, onWait: () => controller.abort(new Error('Cancelled.')) });
    await expect(waiting).rejects.toThrow('Cancelled.');
    expect(db.calls).toEqual([`pg_try_advisory_lock(${SWAP_LOCK})`]);
    expect(db.release).toHaveBeenCalledWith(true);
  });

  it('lets its work lock go and takes it again on its own client, and closes the client at its end', async () => {
    const hold = await startWhenHostIsFree(BUILD, options().options);
    db.calls.length = 0;
    await hold.letGo();
    await hold.letGo();
    await hold.retake();
    await hold.release();
    await hold.retake();
    expect(db.calls).toEqual([`pg_advisory_unlock(${BUILD_AT_WORK}, 12)`, `pg_advisory_lock(${BUILD_AT_WORK}, 12)`]);
    expect(db.release).toHaveBeenCalledWith(true);
  });
});

describe('what a wait says (#3285)', () => {
  it("names the runs and the host's memory on a build's row, and neither where anyone reads it", () => {
    const runs = { runs: [{ logId: 169, source: 'Monuments & memorials', dryRun: false }, { logId: 170, source: 'Towers', dryRun: true }] };
    expect(startWaitWords(runs, true)).toBe('Waiting to start until the run of Monuments & memorials and Towers (a dry run) end');
    expect(startWaitWords(runs, false)).toBe('Waiting to start until the sync work under way ends');
    expect(startWaitWords({ runs: [] }, true)).toBe('Waiting to start until the sync work under way ends');
    expect(startWaitWords({ memory: { available: 7.9 * GB, floor: 12 * GB } }, true))
      .toBe('Waiting to start until the host has 12.0 GB of memory available. It has 7.9 GB now');
    expect(startWaitWords({ memory: { available: 7.9 * GB, floor: 12 * GB } }, false))
      .toBe('Waiting to start until the host has enough memory available');
  });

  it("names on a run's card the work it waits for", () => {
    expect(busyWords([{ kind: 'build', id: 12, name: 'OpenStreetMap layer' }, { kind: 'computation', id: 3, name: 'Administrative' }]))
      .toBe('Waiting to start until the dump worker finishes: OpenStreetMap layer (a build), Administrative (a geometry computation)');
  });
});
