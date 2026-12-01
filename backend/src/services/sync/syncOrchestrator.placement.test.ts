/**
 * Placing what a run moved, at the end of the run.
 *
 * A sync places the experiences whose locations it inserted, moved or dropped,
 * in every world view that has geometry, after the log is closed — and reports
 * rather than throws when that fails, so a run is never left reported as
 * running over a stale `experience_regions`. These pin what the orchestrator
 * owes that phase: which objects, once per world view, however the run ended,
 * and what the log and the panel are told through it.
 *
 * Its own file beside `syncOrchestrator.test.ts`: the suite is split by the
 * surface under test; the mocks are the same ones, restated.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { orchestrateSync, getSyncStatus } from './syncOrchestrator.js';
import type { SyncServiceConfig, ProcessItemResult } from './syncContract.js';
import { runningSyncs } from './types.js';

// The end of a run copies the Wikipedia editions from the subset (#2209): a
// statement on the real pool, which a unit spec must never reach.
vi.mock('./subset/runDoor.js', () => ({ wikidataRunDoor: vi.fn(async () => vi.fn()), wikidataReadDay: vi.fn(async () => '2026-11-30') }));
vi.mock('./wikipediaEditions.js', () => ({ refreshWikipediaEditions: vi.fn().mockResolvedValue(null) }));
vi.mock('./findSiteProposals.js', () => ({ proposeFindSites: vi.fn().mockResolvedValue(null) }));
vi.mock('./timeProposals.js', () => ({ proposeOpeningTimes: vi.fn().mockResolvedValue(undefined) }));

vi.mock('./syncUtils.js', () => ({
  createSyncLog: vi.fn().mockResolvedValue(42),
  updateSyncLog: vi.fn().mockResolvedValue(undefined),
  writeSyncLogProgress: vi.fn().mockResolvedValue(true),
  annotateClosedSyncLog: vi.fn().mockResolvedValue(undefined),
  readUnplacedExperiences: vi.fn().mockResolvedValue({ logIds: [], experienceIds: [] }),
  clearUnplacedExperiences: vi.fn().mockResolvedValue(0),
}));

vi.mock('./changeRecorder.js', () => ({
  recordSyncChanges: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./regionAssignmentService.js', () => ({
  assignRegionsForExperiences: vi.fn().mockResolvedValue(3),
  worldViewsWithGeometry: vi.fn().mockResolvedValue([5]),
}));

vi.mock('./pinQuestion.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./pinQuestion.js')>()),
  // The run's questions about a curator's pin read and write the database (#1367).
  pinnedRows: vi.fn().mockResolvedValue([]),
  writePinQuestions: vi.fn().mockResolvedValue(undefined),
}));

// What other kinds handed over (ADR-0102): none here, and nothing recorded.
vi.mock('./handOvers.js', () => ({
  recordHandOvers: vi.fn().mockResolvedValue(0),
  readHandOvers: vi.fn().mockResolvedValue(new Map()),
}));
vi.mock('./admission.js', () => ({
  admissionSweepSkipReason: vi.fn().mockReturnValue(null),
  countAdmitted: vi.fn().mockResolvedValue(0),
  markRefused: vi.fn().mockResolvedValue([]),
  filePutBackTypes: vi.fn().mockResolvedValue([]),
  restoreAdmission: vi.fn().mockResolvedValue([]),
  markNotAdmitted: vi.fn().mockResolvedValue([]),
}));

vi.mock('./missingDetection.js', () => ({
  missingDetectionSkipReason: vi.fn().mockReturnValue(null),
  flagMissingExperiences: vi.fn().mockResolvedValue([]),
  countActiveExperiences: vi.fn().mockResolvedValue(0),
  countSeenAmongActive: vi.fn().mockResolvedValue(0),
}));

import {
  updateSyncLog, annotateClosedSyncLog, clearUnplacedExperiences, readUnplacedExperiences,
} from './syncUtils.js';
import { recordSyncChanges } from './changeRecorder.js';
import { assignRegionsForExperiences, worldViewsWithGeometry } from './regionAssignmentService.js';

const TEST_SOURCE_ID = 999;

interface TestItem {
  id: string;
  name: string;
}

/** A processItem result of the given outcome, with a matching change set. */
function processed(outcome: 'created' | 'updated' | 'unchanged'): ProcessItemResult {
  return {
    outcome,
    experienceId: 501,
    nameSnapshot: 'Item',
    returnedFromMissing: false,
    changeSet: {
      changeType: outcome,
      changedFields: outcome === 'updated'
        ? [{ field: 'description', old: 'a', new: 'b', significance: 'minor', curatedConflict: false, held: false }]
        : [],
      significance: outcome === 'updated' ? 'minor' : null,
      curatedConflicts: [],
      heldFields: [],
    },
  };
}

function makeConfig(overrides?: Partial<SyncServiceConfig<TestItem>>): SyncServiceConfig<TestItem> {
  return {
    sourceId: TEST_SOURCE_ID,
    logPrefix: '[Test Sync]',
    sourceCompleteness: 'authoritative',
    fetchItems: vi.fn().mockResolvedValue({ items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }], fetchedCount: 2 }),
    processItem: vi.fn().mockResolvedValue(processed('created')),
    getItemName: (item) => item.name,
    getItemId: (item) => item.id,
    ...overrides,
  };
}

describe('placing what moved', () => {
  beforeEach(() => {
    // Reset, not clear. `mockClear` keeps the implementation, so a
    // `mockRejectedValue` installed by one test survives into every later one —
    // and a test asserting only call arguments then passes against a mock that
    // never resolves, which is how a failing placement can look like a working
    // one.
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(3);
    (worldViewsWithGeometry as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue([5]);
    (annotateClosedSyncLog as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(undefined);
    runningSyncs.delete(TEST_SOURCE_ID);
  });

  it('places the experiences whose locations moved, once per world view', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockImplementationOnce(async (_i, _p, ctx) => {
          ctx.onLocationsChanged(11);
          return { ...processed('created'), experienceId: 11 };
        })
        .mockResolvedValueOnce({ ...processed('unchanged'), experienceId: 12 }),
    });

    await orchestrateSync(config, null);

    // Only the one that moved. The other's assignments are still correct, and
    // recomputing them is the churn this whole change removes.
    expect(assignRegionsForExperiences).toHaveBeenCalledWith([11], 5);
  });

  it('leaves assignments alone when nothing moved', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValue(processed('unchanged')),
    });

    await orchestrateSync(config, null);

    // Not merely "assigned nothing" — it must not even ask which world views
    // exist, since an ordinary run is expected to reach this with an empty set.
    expect(worldViewsWithGeometry).not.toHaveBeenCalled();
    expect(assignRegionsForExperiences).not.toHaveBeenCalled();
  });

  it('places nothing on a preview', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_i, _p, ctx) => {
        ctx.onLocationsChanged(11);
        return { ...processed('created'), experienceId: 11 };
      }),
    });

    await orchestrateSync(config, null, { dryRun: true });

    // A dry run writes no locations, so there is nothing placed either — and
    // placing would be a write, which is the one thing a preview promises not
    // to do.
    expect(assignRegionsForExperiences).not.toHaveBeenCalled();
  });

  it('places what a cancelled run already moved', async () => {
    // A cancel is a button, not a rare fault, and a run stopped halfway has
    // already written the points it got to. Leaving those unplaced puts real
    // objects in the wrong region, or nowhere, until someone notices.
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, progress, ctx) => {
        ctx.onLocationsChanged(11);
        progress.cancel = true;
        return { ...processed('updated'), experienceId: 11 };
      }),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow();

    expect(assignRegionsForExperiences).toHaveBeenCalledWith([11], 5);
  });

  it('records a placement failure in the log, so an operator can see it', async () => {
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>)
      .mockRejectedValue(new Error('geometry exploded'));
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_i, _p, ctx) => {
        ctx.onLocationsChanged(11);
        return { ...processed('created'), experienceId: 11 };
      }),
    });

    await orchestrateSync(config, null);

    // The log is already closed as a success by this point. Left on the console
    // only, an operator would have no way to know that experience_regions is
    // stale for what this run moved, or that a full re-assignment fixes it.
    const note = (annotateClosedSyncLog as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    expect(note?.[1]).toBe('partial');
    expect(JSON.stringify(note?.[2])).toContain('region-assignment');
  });

  it('keeps a cancelled run cancelled, even when placement then fails', async () => {
    // `recordSyncFailure` writes `cancelled` for a stopped run, and that is a
    // fact of its own: the history panel renders it as its own chip, and it
    // survives nowhere else in the row. Overwriting it with `partial` would
    // lose that an operator stopped this run.
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>)
      .mockRejectedValue(new Error('geometry exploded'));
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, progress, ctx) => {
        ctx.onLocationsChanged(11);
        progress.cancel = true;
        return { ...processed('updated'), experienceId: 11 };
      }),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow();

    const note = (annotateClosedSyncLog as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    expect(note?.[1]).toBe('cancelled');
    expect(JSON.stringify(note?.[2])).toContain('region-assignment');
  });

  it('does not let a failed assignment fail the run', async () => {
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('geometry exploded'));
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_i, _p, ctx) => {
        ctx.onLocationsChanged(11);
        return { ...processed('created'), experienceId: 11 };
      }),
    });

    await expect(orchestrateSync(config, null)).resolves.toBeUndefined();

    // The log is already closed by this point. Throwing here would leave the
    // run reported as still running, which is the failure mode recording the
    // changeset was hardened against for the same reason.
    expect(updateSyncLog).toHaveBeenCalled();
  });

  it('drops the object name once the last item is processed', async () => {
    // The panel shows `currentItem` whenever it is non-empty, and the loop is
    // the only thing that has one. Left set, the last object's name sat under
    // the bar through missing detection, the changeset, the log closure and
    // the whole placement phase — twenty minutes on the worship source's first
    // run (#850) — as if the run were still handling it.
    let nameAfterLoop: string | undefined;
    (recordSyncChanges as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      nameAfterLoop = getSyncStatus(TEST_SOURCE_ID)?.currentItem;
    });
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_i, _p, ctx) => {
        ctx.onLocationsChanged(11);
        return { ...processed('created'), experienceId: 11 };
      }),
    });

    await orchestrateSync(config, null);

    expect(nameAfterLoop).toBe('');
  });

  it('drops the object name on a cancelled run too', async () => {
    // A cancel throws at the top of the next iteration, before that item's
    // name is assigned — so the finished item's name is what survives, and a
    // cancelled run still enters the placement phase for what it moved. The
    // loop owns its invalidation on both exits, or the #850 symptom keeps
    // the one path whose window is not short.
    let nameDuringPlacement: string | undefined;
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      nameDuringPlacement = getSyncStatus(TEST_SOURCE_ID)?.currentItem;
      return 3;
    });
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, progress, ctx) => {
        ctx.onLocationsChanged(11);
        progress.cancel = true;
        return { ...processed('updated'), experienceId: 11 };
      }),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow();

    expect(nameDuringPlacement).toBe('');
  });

  it('names the tidying up after the last item, not that item', async () => {
    // The primary line, above the bar. `Processing N/N: <name>` is what the
    // loop leaves there, and the completion line is written only after
    // missing detection, the admission sweep, the changeset and the log
    // close — so the name stayed in the most prominent place on the card
    // for that whole window, whatever the caption said.
    let lineAfterLoop: string | undefined;
    (recordSyncChanges as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      lineAfterLoop = getSyncStatus(TEST_SOURCE_ID)?.statusMessage;
    });

    await orchestrateSync(makeConfig(), null);

    expect(lineAfterLoop).toBe('Processed 2/2, tidying up...');
  });

  it('says how many objects the placement phase is placing', async () => {
    // "For what moved" named the phase and nothing else. The count is what
    // tells an admin whether the phase is a blink or a wait.
    let labelDuringPlacement: string | undefined;
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      labelDuringPlacement = getSyncStatus(TEST_SOURCE_ID)?.statusMessage;
      return 3;
    });
    const config = makeConfig({
      processItem: vi.fn()
        .mockImplementationOnce(async (_i, _p, ctx) => {
          ctx.onLocationsChanged(11);
          return { ...processed('created'), experienceId: 11 };
        })
        .mockImplementationOnce(async (_i, _p, ctx) => {
          ctx.onLocationsChanged(12);
          return { ...processed('created'), experienceId: 12 };
        }),
    });

    await orchestrateSync(config, null);

    expect(labelDuringPlacement).toBe('Assigning regions for 2 moved objects...');
  });
});

describe('what earlier runs moved and never placed (#1152)', () => {
  const read = readUnplacedExperiences as ReturnType<typeof vi.fn>;
  const clear = clearUnplacedExperiences as ReturnType<typeof vi.fn>;
  /** Run 40 was killed while placing object 7, run 41 while placing 8 and 11. */
  const leftOver = { logIds: [40, 41], experienceIds: [7, 8, 11] };

  /** A run that moves object 11 itself. */
  const movesEleven = () => makeConfig({
    processItem: vi.fn().mockImplementation(async (_i, _p, ctx) => {
      ctx.onLocationsChanged(11);
      return { ...processed('updated'), experienceId: 11 };
    }),
  });

  beforeEach(() => {
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(3);
    (worldViewsWithGeometry as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue([5]);
    (annotateClosedSyncLog as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(undefined);
    read.mockReset().mockResolvedValue(leftOver);
    clear.mockReset().mockResolvedValue(2);
    runningSyncs.delete(TEST_SOURCE_ID);
  });

  it('places them with what this run moved, asking only of the runs before its own', async () => {
    await orchestrateSync(movesEleven(), null);

    expect(read).toHaveBeenCalledWith(TEST_SOURCE_ID, 42);
    const [ids, worldView] = (assignRegionsForExperiences as ReturnType<typeof vi.fn>).mock.calls[0];
    expect([...ids].sort((a: number, b: number) => a - b)).toEqual([7, 8, 11]);
    expect(worldView).toBe(5);
  });

  it('empties this run\'s list and the lists it took over once placement succeeds', async () => {
    await orchestrateSync(movesEleven(), null);

    expect(clear).toHaveBeenCalledWith([42, 40, 41]);
  });

  it('leaves every list standing when placement fails, for the next run to place again', async () => {
    (assignRegionsForExperiences as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('geometry exploded'));

    await orchestrateSync(movesEleven(), null);

    expect(clear).not.toHaveBeenCalled();
    const note = (annotateClosedSyncLog as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    expect(note?.[1]).toBe('partial');
  });

  it('neither takes over nor empties anything on a preview', async () => {
    await orchestrateSync(movesEleven(), null, { dryRun: true });

    expect(read).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(assignRegionsForExperiences).not.toHaveBeenCalled();
  });

  it('places only its own when the list cannot be read, and leaves the earlier rows theirs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    read.mockRejectedValue(new Error('connection reset'));

    await orchestrateSync(movesEleven(), null);

    expect(assignRegionsForExperiences).toHaveBeenCalledWith([11], 5);
    expect(clear).toHaveBeenCalledWith([42]);
  });
});
