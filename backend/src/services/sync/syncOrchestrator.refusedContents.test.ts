/**
 * The objects an admitted row holds that a kind's rule turned down (#890).
 *
 * The venue-side read refuses a film in an art museum's collection, a conclave
 * a cathedral's `P276` names, a meteorite in an archaeology museum's case. Two
 * things have to follow, and neither is the collector's to do: the refusal
 * reaches the run's changeset as a `filtered` row, so a person reads its
 * classes; and nothing is marked for it — `filtered` is matched against the
 * source's own rows by external id, and an object is not a row of the source.
 * And an entity both lists name — a chapel the fame door refused that an
 * admitted basilica's `P276` names — is one row and one count, the row's
 * refusal standing.
 *
 * Its own file beside `syncOrchestrator.test.ts`: the suite is split by the
 * surface under test; the mocks are the same ones, restated.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { orchestrateSync } from './syncOrchestrator.js';
import type { SyncServiceConfig, ProcessItemResult, FetchResult } from './syncContract.js';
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

import { updateSyncLog } from './syncUtils.js';
import { recordSyncChanges } from './changeRecorder.js';
import { markRefused } from './admission.js';
import { recordHandOvers } from './handOvers.js';
import { why } from '@tyr/shared/admission';
import { whyLine } from './whyLine.js';

const TEST_SOURCE_ID = 999;

interface TestItem {
  id: string;
  name: string;
}

function created(): ProcessItemResult {
  return {
    outcome: 'created',
    experienceId: 501,
    nameSnapshot: 'Item',
    returnedFromMissing: false,
    changeSet: {
      changeType: 'created', changedFields: [], significance: null,
      curatedConflicts: [], heldFields: [],
    },
  };
}

function runWith(fetched: FetchResult<TestItem>): SyncServiceConfig<TestItem> {
  return {
    sourceId: TEST_SOURCE_ID,
    logPrefix: '[Test Sync]',
    sourceCompleteness: 'ranked',
    fetchItems: vi.fn().mockResolvedValue(fetched),
    processItem: vi.fn().mockResolvedValue(created()),
    getItemName: (item) => item.name,
    getItemId: (item) => item.id,
  };
}

const recorded = (): { externalId: string; error: string | null }[] =>
  (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];

describe('an object a row holds that the rule refused', () => {
  beforeEach(() => {
    runningSyncs.clear();
    vi.clearAllMocks();
  });

  it('is reported as a filtered row, and marks nothing', async () => {
    await orchestrateSync(runWith({
      items: [{ id: '1', name: 'Item 1' }],
      fetchedCount: 2,
      refusedContents: [{
        externalId: 'Q900950', name: 'Film in the Collection',
        why: why('not-this-kind', { label: 'film', heldByLabels: ['Louvre Museum'] }),
      }],
    }), 1);

    expect(markRefused).toHaveBeenCalledWith(TEST_SOURCE_ID, [], false, 42);
    expect(recorded().find((r) => r.externalId === 'Q900950')).toMatchObject({
      changeType: 'filtered',
      nameSnapshot: 'Film in the Collection',
      experienceId: null,
      error: 'not-this-kind: label film, heldByLabels Louvre Museum',
    });
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ filtered: 1, errors: 0 }),
      undefined,
    );
  });

  it('is named once when both lists carry it, and the row it names is still marked', async () => {
    const chapel = { externalId: 'Q900001', name: 'Chapel', why: why('below-line', { sitelinks: 17 }) };
    await orchestrateSync(runWith({
      items: [],
      fetchedCount: 2,
      filtered: [chapel],
      refusedContents: [
        { externalId: 'Q900001', name: 'Chapel', why: why('not-this-kind', { label: 'chapel', heldByLabels: ['Basilica'] }) },
        { externalId: 'Q900002', name: 'Conclave', why: why('not-this-kind', { label: 'conclave', heldByLabels: ['Basilica'] }) },
      ],
    }), 1);

    expect(markRefused).toHaveBeenCalledWith(TEST_SOURCE_ID, [chapel], false, 42);
    const rows = recorded();
    const named = rows.filter((r) => r.externalId === 'Q900001');
    expect(named).toHaveLength(1);
    expect(named[0].error).toBe('below-line: sitelinks 17');
    expect(rows.filter((r) => r.externalId === 'Q900002')).toHaveLength(1);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ filtered: 2 }),
      undefined,
    );
  });
});

describe('a work the run admits that another place also holds (#2036)', () => {
  beforeEach(() => {
    runningSyncs.clear();
    vi.clearAllMocks();
  });

  it('is recorded as a hand-over beside the refusals, and neither marked nor reported as refused', async () => {
    // The Thinker admitted through its cast in Buenos Aires; its cast in Musée Rodin is the museum's.
    const thinker = {
      externalId: 'Q18003128', name: 'The Thinker',
      why: why('inside-a-venue', { containerLabel: 'Musée Rodin', holder: 'museum', takenAtOtherCasts: true }), heldIn: ['Q650519'],
    };
    const horseman = {
      externalId: 'Q680156', name: 'Bamberg Horseman',
      why: why('inside-a-venue', { containerLabel: 'Bamberg Cathedral', holder: 'worship' }), heldIn: ['Q5924'],
    };
    await orchestrateSync(runWith({
      items: [{ id: 'Q18003128', name: 'The Thinker' }],
      fetchedCount: 2,
      filtered: [horseman],
      handOvers: [thinker],
    }), 1);

    expect(recordHandOvers).toHaveBeenCalledWith(TEST_SOURCE_ID, [horseman, thinker], 42, false);
    expect(markRefused).toHaveBeenCalledWith(TEST_SOURCE_ID, [horseman], false, 42);
    expect(recorded().filter((r) => r.externalId === 'Q18003128').map((r) => r.error)).not.toContain(whyLine(thinker.why));
  });
});
