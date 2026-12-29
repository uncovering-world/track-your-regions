/**
 * Tests for the run's own lifecycle: it refuses to start twice, it stops when
 * asked, it fails when the source does, and it leaves the registry as it found
 * it — plus the three reads and the one write that registry answers.
 *
 * All of it in isolation from any database or external API: every callback and
 * every sync-log utility is mocked, and what the run then does to a changeset
 * is the four sibling files' subject (`syncOrchestrator.log`, `.changeset`,
 * `.held`, `.sweep`), which share the builders and the mock reset through
 * `syncOrchestrator.fixtures.ts`.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The end of a run copies the Wikipedia editions from the subset (#2209): a
// statement on the real pool, which a unit spec must never reach.
vi.mock('./subset/runDoor.js', () => ({ wikidataRunDoor: vi.fn(async () => vi.fn()), wikidataReadDay: vi.fn(async () => '2026-11-30') }));
vi.mock('./wikipediaEditions.js', () => ({ refreshWikipediaEditions: vi.fn().mockResolvedValue(null) }));
vi.mock('./websiteLanguages.js', () => ({ refreshWebsiteLanguages: vi.fn().mockResolvedValue(null) }));
vi.mock('./findSiteProposals.js', () => ({ proposeFindSites: vi.fn().mockResolvedValue(null) }));
vi.mock('./successorProposals.js', () => ({ proposeStatedSuccessors: vi.fn().mockResolvedValue(null) }));
vi.mock('./timeProposals.js', () => ({ proposeOpeningTimes: vi.fn().mockResolvedValue(undefined) }));

// Mock sync log utilities — these hit the database
vi.mock('./syncUtils.js', () => ({
  createSyncLog: vi.fn().mockResolvedValue(42),
  updateSyncLog: vi.fn().mockResolvedValue(undefined),
  writeSyncLogProgress: vi.fn().mockResolvedValue(true),
}));

vi.mock('./changeRecorder.js', () => ({
  recordSyncChanges: vi.fn().mockResolvedValue(undefined),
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

import { orchestrateSync, getSyncStatus, cancelSync, isCancellable } from './syncOrchestrator.js';
import { runningSyncs, type SyncProgress } from './types.js';
import { mayAskLive, spendLiveRequest } from '../liveRequests.js';
import { countPaidQuestions } from '../ai/paidQuestions.js';
import { createSyncLog, updateSyncLog } from './syncUtils.js';
import { recordSyncChanges } from './changeRecorder.js';
import { restoreAdmission } from './admission.js';
import {
  TEST_SOURCE_ID, processed, makeProgress, makeConfig, resetOrchestratorMocks,
  restoreOrchestratorTimers,
} from './syncOrchestrator.fixtures.js';

describe('orchestrateSync', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('should throw when sync is already running', async () => {
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ status: 'processing' }));

    const config = makeConfig();
    await expect(orchestrateSync(config, null))
      .rejects.toThrow('sync already in progress');
  });

  it('should allow starting a new sync after previous completed', async () => {
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ status: 'complete', statusMessage: 'Done', progress: 10, created: 10 }));

    const config = makeConfig();
    await orchestrateSync(config, null);

    expect(config.fetchItems).toHaveBeenCalledOnce();
  });

  it('empties nothing before it starts, whatever it was asked for', async () => {
    // A run refreshes what the source offers and marks what it withdrew. There
    // is no mode that empties the source first: the visit records and manual
    // region assignments that went with it are the one thing no later run can
    // rebuild. The config has no cleanup hook to call, and this holds the line
    // against one appearing.
    const config = makeConfig();
    await orchestrateSync(config, null, { force: true } as never);

    expect(Object.keys(config)).not.toContain('cleanup');
    expect(config.fetchItems).toHaveBeenCalledOnce();
  });

  it('should handle cancellation during processing', async () => {
    const config = makeConfig({
      recomputesMembership: true,
      processItem: vi.fn().mockImplementation(async (_item, progress) => {
        progress.cancel = true; // Simulate cancel on first item
        return processed('created');
      }),
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }, { id: '3', name: 'C' }],
        fetchedCount: 3,
      }),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow('Sync cancelled');

    // Should have processed only the first item before cancel was detected
    expect(config.processItem).toHaveBeenCalledTimes(1);

    const status = runningSyncs.get(TEST_SOURCE_ID);
    expect(status?.status).toBe('cancelled');

    // A cancel exits ahead of the admission step, so a row this run selected
    // but had not yet re-admitted is left as it was (#760).
    expect(restoreAdmission).not.toHaveBeenCalled();
  });

  it('counts what the run asks outside, stops it at its share and says so as it ends (ADR-0303)', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fetchItems = vi.fn(async () => {
      while (mayAskLive()) spendLiveRequest('https://en.wikipedia.org/w/api.php');
      return { items: [], fetchedCount: 0 };
    });

    await orchestrateSync(makeConfig({ fetchItems }), null);
    expect(runningSyncs.get(TEST_SOURCE_ID)?.statusMessage).toMatch(/Wikipedia, Commons and Wikidata were asked 50 times, the most this run may/);
    expect(log.mock.calls.flat()).toContain('[Test Sync] Asked outside services 50 times: en.wikipedia.org 50; its share of 50 is spent, the rest is left for the next run');

    runningSyncs.clear();
    await orchestrateSync(makeConfig({ fetchItems, liveRequestsPerRun: 60 }), null);
    expect(runningSyncs.get(TEST_SOURCE_ID)?.liveRequests).toMatchObject({ total: 60, share: 60 });
    log.mockRestore();
  });

  it.each([['ends', false], ['fails', true]])('keeps what it asked and paid on its row when it %s (#3439)', async (_how, fails) => {
    const fetchItems = vi.fn(async () => {
      spendLiveRequest('https://en.wikipedia.org/w/api.php');
      countPaidQuestions('jev-1.16.0', 2, 0.01);
      if (fails) throw new Error('the source is down');
      return { items: [], fetchedCount: 0 };
    });

    await orchestrateSync(makeConfig({ fetchItems }), null).catch(() => undefined);

    expect(vi.mocked(updateSyncLog).mock.calls.at(-1)?.[2]).toMatchObject({
      liveRequests: { total: 1, byHost: { 'en.wikipedia.org': 1 }, stopped: false },
      paidQuestions: { 'jev-1.16.0': { calls: 2, usd: 0.01 } },
    });
  });

  it('should propagate fetch errors as sync failures', async () => {
    const config = makeConfig({
      fetchItems: vi.fn().mockRejectedValue(new Error('API down')),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow('API down');

    const status = runningSyncs.get(TEST_SOURCE_ID);
    expect(status?.status).toBe('failed');
    // A sentence for the card; 'API down' is the run log's and the server's (#1021).
    expect(status?.statusMessage).toBe('its entry in the sync history has the cause.');
  });

  it('points at the server log when the run never wrote a history entry', async () => {
    // The database down as the run starts: createSyncLog fails inside the
    // try, so there is no row in the sync history to point at.
    vi.mocked(createSyncLog).mockRejectedValueOnce(new Error('connection terminated'));

    await expect(orchestrateSync(makeConfig(), null)).rejects.toThrow('connection terminated');

    expect(runningSyncs.get(TEST_SOURCE_ID)?.statusMessage).toBe('the server log has the cause.');
  });

  it('points at the server log when the history row could not be updated', async () => {
    // The database lost mid-run: the row exists but never gets the cause, so
    // the history would show a run with no reason.
    vi.mocked(updateSyncLog).mockRejectedValueOnce(new Error('connection terminated'));
    const config = makeConfig({ fetchItems: vi.fn().mockRejectedValue(new Error('API down')) });

    await expect(orchestrateSync(config, null)).rejects.toThrow();

    expect(runningSyncs.get(TEST_SOURCE_ID)?.statusMessage).toBe('the server log has the cause.');
  });

  it('goes on past an after-items step that fails, to the changeset and a closed run', async () => {
    // The step is a summary of what the items did (#1269); their writes have
    // landed, so the rest of the run must not be abandoned over it.
    const config = makeConfig({ afterItems: vi.fn().mockRejectedValue(new Error('log row locked')) });

    await orchestrateSync(config, null);

    expect(config.afterItems).toHaveBeenCalledOnce();
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success', expect.anything(), undefined);
  });

  it('does the source\'s last step once the changeset is kept, and ends as it would have where a Cancel stops it or it fails', async () => {
    const order: string[] = [];
    vi.mocked(recordSyncChanges).mockImplementationOnce(async () => { order.push('changeset'); });
    const lastStep = vi.fn(async (progress: SyncProgress) => {
      progress.datingParts = true;
      order.push(`last step, stopped ${cancelSync(TEST_SOURCE_ID)}`);
      progress.datingParts = false;
      throw new Error('statement timeout');
    });
    await orchestrateSync(makeConfig({ lastStep }), null);

    expect(order).toEqual(['changeset', 'last step, stopped true']);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success', expect.anything(), undefined);
    expect(getSyncStatus(TEST_SOURCE_ID)?.status).toBe('complete');
  });

  it('should clean up runningSyncs after 30s delay', async () => {
    const config = makeConfig();
    await orchestrateSync(config, null);

    // Progress still exists immediately after sync
    expect(runningSyncs.has(TEST_SOURCE_ID)).toBe(true);

    // Advance past the 30s cleanup timer
    vi.advanceTimersByTime(31000);

    expect(runningSyncs.has(TEST_SOURCE_ID)).toBe(false);
  });

  it('should not clean up runningSyncs if a new sync started', async () => {
    const config = makeConfig();
    await orchestrateSync(config, null);

    // Simulate a new sync starting before cleanup fires
    const newProgress = makeProgress({ status: 'fetching', statusMessage: 'New sync', total: 0 });
    runningSyncs.set(TEST_SOURCE_ID, newProgress);

    vi.advanceTimersByTime(31000);

    // Old cleanup should NOT have removed the new sync's progress
    expect(runningSyncs.get(TEST_SOURCE_ID)).toBe(newProgress);
  });
});

describe('getSyncStatus', () => {
  beforeEach(() => runningSyncs.clear());
  afterEach(() => runningSyncs.clear());

  it('should return null when no sync exists', () => {
    expect(getSyncStatus(TEST_SOURCE_ID)).toBeNull();
  });

  it('should return progress when sync exists', () => {
    const progress = makeProgress({ statusMessage: 'Working', progress: 5, created: 3, updated: 2, currentItem: 'Item 5', logId: 42 });
    runningSyncs.set(TEST_SOURCE_ID, progress);

    expect(getSyncStatus(TEST_SOURCE_ID)).toBe(progress);
  });
});

describe('cancelSync', () => {
  beforeEach(() => runningSyncs.clear());
  afterEach(() => runningSyncs.clear());

  it('should return false when no sync exists', () => {
    expect(cancelSync(TEST_SOURCE_ID)).toBe(false);
  });

  it('should cancel a running sync', () => {
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ statusMessage: 'Working', progress: 5, created: 3, updated: 2, currentItem: 'Item 5', logId: 42 }));

    expect(cancelSync(TEST_SOURCE_ID)).toBe(true);

    const progress = runningSyncs.get(TEST_SOURCE_ID);
    expect(progress?.cancel).toBe(true);
    expect(progress?.statusMessage).toBe('Cancelling...');
  });

  it('should not cancel an already-complete sync', () => {
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ status: 'complete', statusMessage: 'Done', progress: 10, created: 10, logId: 42 }));

    expect(cancelSync(TEST_SOURCE_ID)).toBe(false);
  });

  it('should not cancel a failed sync', () => {
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ status: 'failed', statusMessage: 'Error', total: 0, errors: 1, logId: 42 }));

    expect(cancelSync(TEST_SOURCE_ID)).toBe(false);
  });

  it('stops every source of a pass, the waiting ones included (ADR-0132)', () => {
    const passSources = [TEST_SOURCE_ID, TEST_SOURCE_ID + 1];
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ passSources, logId: 42 }));
    runningSyncs.set(TEST_SOURCE_ID + 1, makeProgress({ status: 'fetching', passSources }));

    // Pressed on the source that is still waiting for its turn.
    expect(cancelSync(TEST_SOURCE_ID + 1)).toBe(true);

    expect(runningSyncs.get(TEST_SOURCE_ID)?.cancel).toBe(true);
    expect(runningSyncs.get(TEST_SOURCE_ID + 1)?.cancel).toBe(true);
  });

  it('stops a later kind run alone when pressed on the pass\'s first source, which holds no entry (#2424)', () => {
    // The place pass's card cancels through its first source, Public art (3);
    // a dry run of Squares & streets (9) alone registered 9 only.
    runningSyncs.set(9, makeProgress({ passSources: [9], alone: true, logId: 42 }));

    expect(cancelSync(3)).toBe(true);
    expect(runningSyncs.get(9)?.cancel).toBe(true);
    expect(runningSyncs.has(3)).toBe(false);
  });

  it('reaches no run of another pass, or a source of none', () => {
    // A pass of its own, registered as a pass is, so only the bound by
    // `passOf` keeps a press on the place pass's first source from reaching it.
    runningSyncs.set(TEST_SOURCE_ID, makeProgress({ passSources: [TEST_SOURCE_ID, TEST_SOURCE_ID + 1], logId: 42 }));

    expect(cancelSync(3)).toBe(false);
    expect(cancelSync(1)).toBe(false);
    expect(runningSyncs.get(TEST_SOURCE_ID)?.cancel).toBe(false);
  });
});

describe('registering a location write', () => {
  beforeEach(() => { runningSyncs.delete(TEST_SOURCE_ID); });

  it('keeps what an item wrote even when that item then throws', async () => {
    // The museum service upserts treasures *after* moving the point, and that
    // can throw. Carried back on the result, the id would be lost with the
    // throw while the point had already moved on disk, and its outline would
    // not be read again after the run.
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, _progress, ctx) => {
        ctx.onLocationsChanged(11);
        throw new Error('treasures blew up');
      }),
    });

    await orchestrateSync(config, null);

    expect(runningSyncs.get(TEST_SOURCE_ID)?.moved).toEqual([11]);
  });

  it('keeps what a cancelled run had already moved', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, progress, ctx) => {
        ctx.onLocationsChanged(11);
        progress.cancel = true;
        return { outcome: 'updated', experienceId: 11 };
      }),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow();

    expect(runningSyncs.get(TEST_SOURCE_ID)).toMatchObject({ status: 'cancelled', moved: [11] });
  });

  it('leaves the places it moved on its entry, for the steps after the run to read their outlines (#3293)', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, _progress, ctx) => {
        ctx.onLocationsChanged(11);
        ctx.onLocationsChanged(12);
        return { outcome: 'updated', experienceId: 11 };
      }),
    });

    await orchestrateSync(config, null);

    expect(runningSyncs.get(TEST_SOURCE_ID)?.moved).toEqual([11, 12]);
  });

  it('leaves no moved places on a preview, which moves nothing', async () => {
    await orchestrateSync(makeConfig(), null, { dryRun: true });

    expect(runningSyncs.get(TEST_SOURCE_ID)?.moved).toEqual([]);
  });
});

describe('isCancellable', () => {
  const at = (status: SyncProgress['status'], progress: number, total: number) =>
    makeProgress({ status, progress, total });

  it('accepts while items are still being fetched', () => {
    expect(isCancellable(at('fetching', 0, 0))).toBe(true);
  });

  it('accepts while items remain to process', () => {
    expect(isCancellable(at('processing', 3, 10))).toBe(true);
  });

  it('refuses once the last item is done', () => {
    // Nothing reads `progress.cancel` past this point — detection, changeset
    // recording and log closure all ignore it — so accepting would report a
    // cancellation that does not happen and let the run finish as a success.
    expect(isCancellable(at('processing', 10, 10))).toBe(false);
  });

  it('accepts while the run asks about its offered places, which a Cancel stops alone (#1770)', () => {
    expect(isCancellable({ ...at('processing', 10, 10), askingVisitQuestions: true })).toBe(true);
  });

  it('accepts while the run dates the parts of extended sites, which a Cancel stops alone (#3562)', () => {
    expect(isCancellable({ ...at('processing', 10, 10), datingParts: true })).toBe(true);
  });

  it('accepts while the steps after the run go, which read the flag themselves (#1805)', () => {
    expect(isCancellable({ ...at('processing', 10, 10), continues: true })).toBe(true);
  });

  it('refuses a run that has already ended', () => {
    for (const status of ['complete', 'failed', 'cancelled'] as const) {
      expect(isCancellable(at(status, 10, 10))).toBe(false);
    }
  });
});

describe('what the card names once the items are done', () => {
  beforeEach(() => { runningSyncs.delete(TEST_SOURCE_ID); });

  it('names the tidying up after the last item, and no object', async () => {
    // `Processing N/N: <name>` is what the loop leaves above the bar, and the
    // completion line is written only after missing detection, the admission
    // sweep, the changeset and the log close (#850).
    let after: { line?: string; item?: string } = {};
    vi.mocked(recordSyncChanges).mockImplementationOnce(async () => {
      const status = getSyncStatus(TEST_SOURCE_ID);
      after = { line: status?.statusMessage, item: status?.currentItem };
    });

    await orchestrateSync(makeConfig(), null);

    expect(after.line).toMatch(/^Processed (\d+)\/\1, tidying up\.\.\.$/);
    expect(after.item).toBe('');
  });

  it('drops the object name on a cancelled run too', async () => {
    // A cancel throws at the top of the next iteration, before that item's
    // name is assigned, so the finished item's name would survive.
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async (_item, progress) => {
        progress.cancel = true;
        return { outcome: 'updated', experienceId: 11 };
      }),
    });

    await expect(orchestrateSync(config, null)).rejects.toThrow();

    expect(getSyncStatus(TEST_SOURCE_ID)?.currentItem).toBe('');
  });
});
