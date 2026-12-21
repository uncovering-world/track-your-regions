import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The parts the catalogue's answers gave an item, exact or on Jev's sure
 * reading, whose outlines are read from the OpenStreetMap layer in place
 * rather than at its next build (#3293): the search answers them, and the
 * card's own *Find component items* reads them once it has ended.
 */

vi.mock('./componentItemFinder.js', () => ({
  FINDER_STEPS: 1,
  findComponentItems: vi.fn(async () => ({
    report: { points: 3, wholeSites: 0, settlements: 0, atTheComponent: 0, partOf: 0, near: 0, numbered: 0, toponym: 0, exact: 0, queries: 4, dumpDate: '2026-12-14' },
    matches: [],
  })),
}));
vi.mock('./componentTables/tableHints.js', () => ({ tableHints: vi.fn(async () => ({ reports: [] })) }));
vi.mock('./pointHints.js', () => ({ findPointHints: vi.fn(async () => ({ points: 0, hints: 0 })) }));
vi.mock('../dumps/swapGuard.js', () => ({ holdCopiesForReading: vi.fn(async () => async () => undefined) }));
vi.mock('./osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));

import { findUnescoComponentItems, runComponentItemSearch, type AcceptExact } from './componentItemJob.js';
import { readOutlinesAfterCommit } from './osm/outlinesAfterCommit.js';
import { findPointHints } from './pointHints.js';
import { holdCopiesForReading } from '../dumps/swapGuard.js';
import { Operation } from '../operationProgress.js';
import { runningSyncs, type SyncProgress } from './types.js';

const answered = { accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 };
/** A catalogue's answer that gave `parts` an item. */
const gives = (parts: number[]): AcceptExact => vi.fn(async (_site, run) => { run.onConfirmed?.(parts); return answered; });
const nothing: AcceptExact = vi.fn(async () => ({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 }));
const noReadings = vi.fn(async () => ({ read: 0, sites: 0, left: 0, kept: 0 }));

const progress = () => ({ cancel: false, statusMessage: '' }) as unknown as SyncProgress;

beforeEach(() => {
  vi.mocked(readOutlinesAfterCommit).mockClear();
  runningSyncs.clear();
});

describe('the parts the search\'s answers gave an item (#3293)', () => {
  it('tells its caller the exact candidates\' parts and Jev\'s sure readings\', as each answer commits', async () => {
    const onConfirmed = vi.fn();
    await runComponentItemSearch(progress(), new Operation('[test]', 1, () => undefined), { recordIds: [1], onConfirmed }, gives([5, 3]), noReadings, gives([3, 7]));
    expect(onConfirmed.mock.calls).toEqual([[[5, 3]], [[3, 7]]]);
  });

  it('has the card\'s own search read their outlines once it ends, each part once, and reads none where it gave none', async () => {
    await findUnescoComponentItems(1, undefined, gives([2914, 2909]), noReadings, gives([2914]));
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([2914, 2909]);

    runningSyncs.clear();
    vi.mocked(readOutlinesAfterCommit).mockClear();
    await findUnescoComponentItems(1, undefined, nothing);
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([]);
  });

  it('reads the outlines of the parts answered before the search failed, and none where it was cancelled', async () => {
    const fails = vi.fn(async () => { throw new Error('Jev went away'); });
    await expect(findUnescoComponentItems(1, undefined, gives([2914]), fails)).rejects.toThrow('Jev went away');
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([2914]);

    runningSyncs.clear();
    vi.mocked(readOutlinesAfterCommit).mockClear();
    const cancelled: AcceptExact = async (_site, run) => {
      run.onConfirmed?.([2914]);
      runningSyncs.get(1)!.cancel = true;
      return answered;
    };
    await findUnescoComponentItems(1, undefined, cancelled);
    expect(readOutlinesAfterCommit).not.toHaveBeenCalled();
  });

  it('reads none where the job was cancelled after the search, while the hints were read', async () => {
    vi.mocked(findPointHints).mockImplementationOnce(async () => {
      runningSyncs.get(1)!.cancel = true;
      return { points: 0, hints: 0 } as Awaited<ReturnType<typeof findPointHints>>;
    });
    await findUnescoComponentItems(1, undefined, gives([2914]));
    expect(runningSyncs.get(1)!.status).toBe('cancelled');
    expect(readOutlinesAfterCommit).not.toHaveBeenCalled();
  });

  it('reads them once the copies are let go', async () => {
    const release = vi.fn(async () => { expect(readOutlinesAfterCommit).not.toHaveBeenCalled(); });
    vi.mocked(holdCopiesForReading).mockResolvedValueOnce(release);
    await findUnescoComponentItems(1, undefined, gives([2914]));
    expect(release).toHaveBeenCalledOnce();
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([2914]);
  });
});
