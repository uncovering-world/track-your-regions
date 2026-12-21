/**
 * Tests for the log a run writes and the state it ends in: the counts it
 * reports, the status it settles on when items fail or nothing changed, a dry
 * run that writes nothing, a changeset that is neither lost nor inserted
 * twice when closing the log throws, and the progress a run writes to its row
 * before the close and never after it (#1131).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The end of a run copies the Wikipedia editions from the subset (#2209): a
// statement on the real pool, which a unit spec must never reach.
vi.mock('./subset/runDoor.js', () => ({ wikidataRunDoor: vi.fn(async () => vi.fn()), wikidataReadDay: vi.fn(async () => '2026-11-30') }));
vi.mock('./wikipediaEditions.js', () => ({ refreshWikipediaEditions: vi.fn().mockResolvedValue(null) }));
vi.mock('./findSiteProposals.js', () => ({ proposeFindSites: vi.fn().mockResolvedValue(null) }));
vi.mock('./timeProposals.js', () => ({ proposeOpeningTimes: vi.fn().mockResolvedValue(undefined) }));

// Mock sync log utilities — these hit the database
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

import { cancelSync, orchestrateSync } from './syncOrchestrator.js';
import { HostBusy } from '../dumps/heavyJobs.js';
import { runningSyncs } from './types.js';
import { createSyncLog, updateSyncLog, writeSyncLogProgress } from './syncUtils.js';
import { recordSyncChanges } from './changeRecorder.js';
import {
  TEST_SOURCE_ID, processed, makeConfig, makeProgress, resetOrchestratorMocks, restoreOrchestratorTimers,
} from './syncOrchestrator.fixtures.js';

describe('orchestrateSync', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('should process all items and report correct counts', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockResolvedValueOnce(processed('created'))
        .mockResolvedValueOnce(processed('updated')),
    });

    await orchestrateSync(config, 1);

    expect(config.fetchItems).toHaveBeenCalledOnce();
    expect(config.processItem).toHaveBeenCalledTimes(2);
    expect(createSyncLog).toHaveBeenCalledWith(TEST_SOURCE_ID, 1, false, null);
    expect(updateSyncLog).toHaveBeenCalledWith(42,
      'success',
      expect.objectContaining({ fetched: 2, created: 1, updated: 1, errors: 0 }),
      undefined,
    );
  });

  it('should report partial status when some items fail', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockResolvedValueOnce(processed('created'))
        .mockRejectedValueOnce(new Error('item failed')),
    });

    await orchestrateSync(config, null);

    expect(updateSyncLog).toHaveBeenCalledWith(42,
      'partial',
      expect.objectContaining({ fetched: 2, created: 1, updated: 0, errors: 1 }),
      [{ externalId: '2', error: 'item failed' }],
    );
  });

  it('should report failed status when all items fail', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockRejectedValue(new Error('boom')),
    });

    await orchestrateSync(config, null);

    expect(updateSyncLog).toHaveBeenCalledWith(42,
      'failed',
      expect.objectContaining({ fetched: 2, created: 0, updated: 0, errors: 2 }),
      expect.arrayContaining([
        { externalId: '1', error: 'boom' },
        { externalId: '2', error: 'boom' },
      ]),
    );
  });

  it('should count pre-processing errors from fetchItems in final status', async () => {
    const config = makeConfig({
      fetchItems: vi.fn().mockImplementation(async (_progress, errorDetails) => {
        // Simulate fetchItems appending pre-processing errors (e.g., museums without coordinates)
        errorDetails.push({ externalId: 'bad-1', error: 'no coordinates' });
        return { items: [{ id: '1', name: 'Item 1' }], fetchedCount: 2 };
      }),
      processItem: vi.fn().mockResolvedValue(processed('created')),
    });

    await orchestrateSync(config, null);

    // Pre-processing error should be reflected in progress.errors and final status
    expect(updateSyncLog).toHaveBeenCalledWith(42,
      'partial', // 1 error + 1 created = partial
      expect.objectContaining({ fetched: 2, created: 1, updated: 0, errors: 1 }),
      [{ externalId: 'bad-1', error: 'no coordinates' }],
    );
  });
});

describe('orchestrateSync changeset recording', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('does not insert the changeset twice when closing the log throws', async () => {
    (updateSyncLog as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('deadlock'));

    await expect(orchestrateSync(makeConfig(), 1)).rejects.toThrow('deadlock');

    // The failure path runs too, but must not write rows the success path
    // already inserted
    expect(recordSyncChanges).toHaveBeenCalledTimes(1);
  });

  it('marks a lost changeset on the failure path too, not only on the success path', async () => {
    (recordSyncChanges as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('value too long'));
    const config = makeConfig({
      fetchItems: vi.fn().mockRejectedValue(new Error('API down')),
    });

    await expect(orchestrateSync(config, 1)).rejects.toThrow('API down');

    // The run card tells a lost record apart from a pre-provenance run by this
    // marker; without it on this path, a failed run is labelled as ancient
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'failed', expect.anything(),
      expect.arrayContaining([expect.objectContaining({ externalId: 'changeset' })]),
    );
  });

  it('closes the log even when the changeset insert fails, and does not call it a success', async () => {
    (recordSyncChanges as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('value too long'));

    await orchestrateSync(makeConfig(), 1);

    // A run whose per-object record never landed is not a clean run
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'partial', expect.objectContaining({ errors: 1 }),
      expect.arrayContaining([
        expect.objectContaining({ externalId: 'changeset' }),
      ]),
    );
  });

  it('marks the log as a dry run and tells processItem', async () => {
    const config = makeConfig();

    await orchestrateSync(config, 1, { dryRun: true });

    expect(createSyncLog).toHaveBeenCalledWith(TEST_SOURCE_ID, 1, true, null);
    expect(config.processItem).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ dryRun: true, syncLogId: 42 }),
    );
  });

  it('takes up the entry a pass registered for it and names the pass\'s first log (ADR-0132)', async () => {
    const waiting = makeProgress({ status: 'fetching', passSources: [TEST_SOURCE_ID - 1, TEST_SOURCE_ID] });
    runningSyncs.set(TEST_SOURCE_ID, waiting);

    await orchestrateSync(makeConfig(), 1, {}, { progress: waiting, firstLogId: 41 });

    expect(createSyncLog).toHaveBeenCalledWith(TEST_SOURCE_ID, 1, false, 41);
    expect(runningSyncs.get(TEST_SOURCE_ID)).toBe(waiting);
    expect(waiting.status).toBe('complete');
    expect(waiting.logId).toBe(42);
    expect(waiting.passSources).toEqual([TEST_SOURCE_ID - 1, TEST_SOURCE_ID]);
    // The pass releases it once its last run ends: a later run of the pass
    // takes minutes, and a Cancel or a merge reads this entry meanwhile.
    vi.advanceTimersByTime(60000);
    expect(runningSyncs.get(TEST_SOURCE_ID)).toBe(waiting);
  });

  it('previews anything it can run, now that no mode deletes first', async () => {
    // The refusal was about force deleting the source before there was
    // anything to preview. With nothing deleted there is nothing to refuse.
    await orchestrateSync(makeConfig(), 1, { force: true, dryRun: true } as never);

    expect(createSyncLog).toHaveBeenCalledWith(TEST_SOURCE_ID, 1, true, null);
  });

  it('puts the run into the failed state, not just a failed message', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockRejectedValue(new Error('boom')),
    });

    await orchestrateSync(config, 1);

    // The UI reads `status`; leaving it 'complete' over a failed verdict is the
    // one case where state and verdict genuinely disagree
    expect(runningSyncs.get(TEST_SOURCE_ID)?.status).toBe('failed');
  });

  it('calls a run partial, not failed, when everything was already current', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockResolvedValueOnce(processed('unchanged'))
        .mockRejectedValueOnce(new Error('No valid coordinates')),
    });

    await orchestrateSync(config, 1);

    expect(updateSyncLog).toHaveBeenCalledWith(42, 'partial',
      expect.objectContaining({ unchanged: 1, errors: 1 }),
      expect.anything(),
    );
  });
});

describe('orchestrateSync progress on the log row', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  const progressWrite = writeSyncLogProgress as ReturnType<typeof vi.fn>;
  const close = updateSyncLog as ReturnType<typeof vi.fn>;

  it('writes where the run stands as soon as its row exists', async () => {
    await orchestrateSync(makeConfig(), 1);

    expect(progressWrite.mock.calls[0]).toEqual([
      42, expect.objectContaining({ phase: 'fetching', statusMessage: 'Initializing...', done: 0, total: 0 }),
    ]);
    expect(progressWrite.mock.invocationCallOrder[0])
      .toBeGreaterThan((createSyncLog as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]);
  });

  it('writes the running counts while the items go through', async () => {
    // Each item takes three seconds, so the writer's gap passes inside the loop.
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        return processed('created');
      }),
    });

    const run = orchestrateSync(config, 1);
    await vi.advanceTimersByTimeAsync(7000);
    await run;

    expect(progressWrite).toHaveBeenCalledWith(
      42, expect.objectContaining({ phase: 'processing', total: 2, created: 1 }),
    );
  });

  it('stops writing before the close, so no running count lands over the final one', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        return processed('created');
      }),
    });

    const run = orchestrateSync(config, 1);
    await vi.advanceTimersByTimeAsync(7000);
    await run;
    const writesAtClose = progressWrite.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60000);

    expect(progressWrite.mock.invocationCallOrder.at(-1)).toBeLessThan(close.mock.invocationCallOrder[0]);
    expect(progressWrite).toHaveBeenCalledTimes(writesAtClose);
  });

  it('stops writing before a failed run closes its row too', async () => {
    const config = makeConfig({ fetchItems: vi.fn().mockRejectedValue(new Error('API down')) });

    await expect(orchestrateSync(config, 1)).rejects.toThrow('API down');
    await vi.advanceTimersByTimeAsync(60000);

    expect(close).toHaveBeenCalledWith(42, 'failed', expect.anything(), expect.anything());
    expect(progressWrite.mock.invocationCallOrder.at(-1)).toBeLessThan(close.mock.invocationCallOrder[0]);
  });

  it('writes a preview\'s progress too', async () => {
    await orchestrateSync(makeConfig(), 1, { dryRun: true });

    expect(progressWrite).toHaveBeenCalledWith(
      42, expect.objectContaining({ phase: 'fetching', statusMessage: 'Initializing preview...' }),
    );
  });

  it('opens no log while a heavy job works, says which on its card, and ends as cancelled with no log on a cancel (#3285)', async () => {
    vi.mocked(createSyncLog).mockRejectedValueOnce(new HostBusy([{ kind: 'build', id: 12, name: 'OpenStreetMap layer' }]));
    const config = makeConfig();
    const running = orchestrateSync(config, 1).catch((error: unknown) => error);
    await vi.waitFor(() => expect(runningSyncs.get(TEST_SOURCE_ID)?.statusMessage)
      .toBe('Waiting to start until the dump worker finishes: OpenStreetMap layer (a build)'));
    expect(cancelSync(TEST_SOURCE_ID)).toBe(true);
    await running;
    expect(createSyncLog).toHaveBeenCalledTimes(1);
    expect(config.fetchItems).not.toHaveBeenCalled();
    expect(updateSyncLog).not.toHaveBeenCalled();
    expect(runningSyncs.get(TEST_SOURCE_ID)).toMatchObject({ status: 'cancelled', statusMessage: 'Sync cancelled.' });
  });
});
