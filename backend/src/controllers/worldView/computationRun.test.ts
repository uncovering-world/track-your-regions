/**
 * A world view's geometry computation as the dump worker runs it (#1658,
 * ADR-0122): the regions deepest first, then the shared borders, with the
 * row closed as the run ended — done, cancelled by an admin through the row,
 * stopped with the worker, or stopped by an error — and never left running.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));
vi.mock('./geometryComputeSingle.js', () => ({
  computeRegionGeometryCore: vi.fn(async () => ({ computed: true, points: 10 })),
  clearRegionGeometry: vi.fn(async () => undefined),
}));
vi.mock('./computationScope.js', () => ({
  loadGroupsToCompute: vi.fn(async () => [{ id: 1, name: 'Adygea', depth: 2, parent_region_id: 2 }, { id: 2, name: 'Russia', depth: 1, parent_region_id: null }]),
}));
/** The host's hold (#3285): granted at once, unless the run was stopped first or a case makes it wait. */
const host = vi.hoisted(() => {
  const hold = { letGo: vi.fn(), retake: vi.fn(), release: vi.fn(async () => undefined) };
  return {
    hold,
    start: vi.fn(async (_job: unknown, options: { signal: AbortSignal; floor: number; onWait: (wait: unknown) => void }) => {
      options.signal.throwIfAborted();
      return hold;
    }),
  };
});
vi.mock('../../services/dumps/heavyJobs.js', async (original) => ({
  ...await original<typeof import('../../services/dumps/heavyJobs.js')>(), startWhenHostIsFree: host.start,
}));
vi.mock('./computationLedger.js', () => ({
  COMPUTATION_BEAT_EVERY_MS: 5_000,
  beatComputation: vi.fn(async () => ({ cancelRequested: false })),
  claimNextComputation: vi.fn(async () => null),
  closeComputation: vi.fn(async () => undefined),
  closeOrphanedComputations: vi.fn(async () => 0),
}));

import { pool } from '../../db/index.js';
import { clearRegionGeometry, computeRegionGeometryCore } from './geometryComputeSingle.js';
import { beatComputation, closeComputation } from './computationLedger.js';
import { runComputation } from './computationRun.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const claimed = { id: 3, world_view_id: 5, force: false, skip_snapping: false };

/** The database the run reads: two regions to compute of ten, one parent of two siblings. */
function stubDatabase(onParents: () => void = () => {}): void {
  mockedQuery.mockImplementation((sql: string) => {
    const text = String(sql);
    if (text.includes('COUNT(*)::int as count')) return Promise.resolve({ rows: [{ count: 10 }] });
    if (text.includes('SELECT id FROM regions WHERE id')) return Promise.resolve({ rows: [{ id: 1 }] });
    if (text.includes('SELECT DISTINCT parent_region_id')) {
      onParents();
      return Promise.resolve({ rows: [{ parent_region_id: 7 }] });
    }
    return Promise.resolve({ rows: [] });
  });
}

const closedWith = () => vi.mocked(closeComputation).mock.calls[0]?.[1];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  stubDatabase();
});

describe("the worker's run of a world view's geometry computation", () => {
  it('computes each region, then simplifies the shared borders, and closes the row with what it did', async () => {
    await runComputation(claimed, new AbortController().signal);
    expect(vi.mocked(computeRegionGeometryCore)).toHaveBeenCalledTimes(2);
    expect(mockedQuery).toHaveBeenCalledWith('SELECT simplify_coverage_regions($1::integer)', [7]);
    expect(closedWith()).toMatchObject({
      status: 'success', outcome: '2 computed, 8 skipped, 0 errors', error: null,
      progress: { progress: 2, total: 2, status: 'Complete' },
    });
  });

  it('beats once it knows what it has to do, so the panel reads the count before the first region', async () => {
    await runComputation(claimed, new AbortController().signal);
    expect(vi.mocked(beatComputation).mock.calls[0]).toEqual([3, expect.objectContaining({ total: 2, progress: 0, skipped: 8 })]);
  });

  it("stops before the next region when an admin's cancel reaches it through the row", async () => {
    vi.mocked(beatComputation).mockResolvedValueOnce({ cancelRequested: true });
    await runComputation(claimed, new AbortController().signal);
    expect(vi.mocked(computeRegionGeometryCore)).not.toHaveBeenCalled();
    expect(closedWith()).toMatchObject({ status: 'cancelled', error: 'Cancelled.', progress: { status: 'Cancelled' } });
  });

  it('ends as stopped, not done, when the worker stops after the last region (#1356)', async () => {
    const stop = new AbortController();
    // The stop lands while the second step reads its parents.
    stubDatabase(() => stop.abort());
    await runComputation(claimed, stop.signal);
    expect(vi.mocked(computeRegionGeometryCore)).toHaveBeenCalledTimes(2);
    expect(mockedQuery).not.toHaveBeenCalledWith('SELECT simplify_coverage_regions($1::integer)', [7]);
    expect(closedWith()).toMatchObject({ status: 'failed' });
    expect(closedWith()?.error).toContain('stopped with the dump worker');
  });

  it('says to start it again when the worker stops under it', async () => {
    const stop = new AbortController();
    vi.mocked(computeRegionGeometryCore).mockImplementationOnce(async () => {
      stop.abort();
      return { computed: true, points: 10 };
    });
    await runComputation(claimed, stop.signal);
    // The region the stop landed in answers; the next one is not started.
    expect(vi.mocked(computeRegionGeometryCore)).toHaveBeenCalledTimes(1);
    expect(closedWith()).toMatchObject({ status: 'failed', error: 'The computation stopped with the dump worker. Start it again to compute what is left.' });
  });

  it('stops at once when the worker was stopped while it took the computation', async () => {
    const stop = new AbortController();
    stop.abort();
    await runComputation(claimed, stop.signal);
    expect(vi.mocked(computeRegionGeometryCore)).not.toHaveBeenCalled();
    expect(closedWith()).toMatchObject({ status: 'failed', error: 'The computation stopped with the dump worker. Start it again to compute what is left.' });
  });

  it("aborts the pipeline's signal on an admin's cancel too, so the statement in flight is cancelled (ADR-0123)", async () => {
    let handed: AbortSignal | undefined;
    vi.mocked(computeRegionGeometryCore).mockImplementationOnce(async (_id, options) => {
      handed = options?.signal;
      // The cancel arrives with the heartbeat while the union runs.
      vi.mocked(beatComputation).mockResolvedValueOnce({ cancelRequested: true });
      await vi.advanceTimersByTimeAsync(5_000);
      return { computed: false, stopped: true, error: 'stopped or cancelled' };
    });
    vi.useFakeTimers();
    await runComputation(claimed, new AbortController().signal);
    vi.useRealTimers();
    expect(handed?.aborted).toBe(true);
    expect(closedWith()).toMatchObject({ status: 'cancelled' });
  });

  it('closes the row as failed when the run itself throws, never leaving it running', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedQuery.mockImplementation((sql: string) => (String(sql).includes('COUNT(*)')
      ? Promise.reject(new Error('connection terminated'))
      : Promise.resolve({ rows: [] })));
    await runComputation(claimed, new AbortController().signal);
    expect(closedWith()).toMatchObject({ status: 'failed', error: "The computation stopped on an error; the dump worker's log has the cause." });
  });

  it('counts a union that outran its bound as an error, and fails its parent rather than union it without the child (#459)', async () => {
    vi.mocked(computeRegionGeometryCore).mockResolvedValueOnce({
      computed: false, timedOut: true, error: 'a statement ran past the 30-minute bound or was cancelled in the database, so its geometry is cleared',
    });
    await runComputation(claimed, new AbortController().signal);
    // Adygea timed out; Russia, its parent, is cleared and failed, never unioned.
    expect(vi.mocked(computeRegionGeometryCore)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(clearRegionGeometry)).toHaveBeenCalledWith(pool, 2);
    expect(closedWith()).toMatchObject({ status: 'success', outcome: '0 computed, 8 skipped, 2 errors' });
  });

  it('hands the region pipeline a signal the worker\'s stop aborts, and counts nothing for a region the stop cancelled', async () => {
    const stop = new AbortController();
    vi.mocked(computeRegionGeometryCore).mockImplementationOnce(async (_id, options) => {
      expect(options?.signal?.aborted).toBe(false);
      stop.abort();
      expect(options?.signal?.aborted).toBe(true);
      return { computed: false, stopped: true, error: 'stopped or cancelled' };
    });
    await runComputation(claimed, stop.signal);
    expect(closedWith()).toMatchObject({ status: 'failed', progress: { computed: 0, errors: 0, skipped: 8 } });
  });

  it('counts a region whose pipeline threw as an error, since it keeps what it held before', async () => {
    vi.mocked(computeRegionGeometryCore).mockResolvedValueOnce({ computed: false, failed: true, error: 'Connection terminated unexpectedly' });
    await runComputation(claimed, new AbortController().signal);
    expect(closedWith()).toMatchObject({ status: 'success', outcome: '1 computed, 8 skipped, 1 errors' });
  });

  it('counts a region the pipeline turned away as skipped, as the run reports it', async () => {
    vi.mocked(computeRegionGeometryCore).mockResolvedValueOnce({ computed: false, error: 'No geometries to merge' });
    await runComputation(claimed, new AbortController().signal);
    expect(closedWith()).toMatchObject({ status: 'success', outcome: '1 computed, 9 skipped, 0 errors' });
  });
});

describe('a computation waits for the host (#3285)', () => {
  it("starts once the host is free, at a computation's floor, and lets the host go at its end", async () => {
    await runComputation(claimed, new AbortController().signal);
    expect(host.start).toHaveBeenCalledWith({ kind: 'computation', id: 3 }, expect.objectContaining({ floor: 4 * 1024 ** 3 }));
    expect(host.hold.release).toHaveBeenCalledTimes(1);
  });

  it('says it waits for the sync work without naming a run, and ends as cancelled when an admin cancels the wait', async () => {
    host.start.mockImplementationOnce(async (_job, options) => {
      options.onWait({ runs: [{ logId: 169, source: 'Monuments & memorials', dryRun: false }] });
      await new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
      return host.hold;
    });
    vi.mocked(beatComputation).mockResolvedValueOnce({ cancelRequested: true });
    vi.useFakeTimers();
    try {
      const running = runComputation(claimed, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(5_000);
      await running;
    } finally {
      vi.useRealTimers();
    }
    expect(vi.mocked(beatComputation)).toHaveBeenCalledWith(3, expect.objectContaining({ status: 'Waiting to start until the sync work under way ends' }));
    expect(vi.mocked(computeRegionGeometryCore)).not.toHaveBeenCalled();
    expect(closedWith()).toMatchObject({ status: 'cancelled', error: 'Cancelled.' });
  });

  it("says it waits for memory without the host's figures, which anyone may read", async () => {
    host.start.mockImplementationOnce(async (_job, options) => {
      options.onWait({ memory: { available: 2.1 * 1024 ** 3, floor: 4 * 1024 ** 3 } });
      await new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
      return host.hold;
    });
    vi.mocked(beatComputation).mockResolvedValueOnce({ cancelRequested: true });
    vi.useFakeTimers();
    try {
      const running = runComputation(claimed, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(5_000);
      await running;
    } finally {
      vi.useRealTimers();
    }
    const said = vi.mocked(beatComputation).mock.calls[0][1].status;
    expect(said).toBe('Waiting to start until the host has enough memory available');
    expect(said).not.toMatch(/GB/);
  });
});
