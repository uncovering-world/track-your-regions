/**
 * Tests for what a run may conclude about rows it did not see: the coverage it
 * measures before writing anything, the rows a rule refuses or a sweep takes
 * out, the badges it sets and takes back, and the objects it flags missing —
 * each with the guard that stops it concluding from too little.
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
  unnamedRows: vi.fn().mockResolvedValue([]),
}));

vi.mock('./missingDetection.js', () => ({
  missingDetectionSkipReason: vi.fn().mockReturnValue(null),
  flagMissingExperiences: vi.fn().mockResolvedValue([]),
  countActiveExperiences: vi.fn().mockResolvedValue(0),
  countSeenAmongActive: vi.fn().mockResolvedValue(0),
}));

import { orchestrateSync } from './syncOrchestrator.js';
import { updateSyncLog } from './syncUtils.js';
import { recordSyncChanges } from './changeRecorder.js';
import { pinnedRows, writePinQuestions } from './pinQuestion.js';
import {
  missingDetectionSkipReason, flagMissingExperiences, countSeenAmongActive,
} from './missingDetection.js';
import {
  admissionSweepSkipReason, countAdmitted, markRefused, restoreAdmission,
  markNotAdmitted,
  unnamedRows,
} from './admission.js';
import { why } from '@tyr/shared/admission';
import {
  TEST_SOURCE_ID, processed, makeConfig, resetOrchestratorMocks, restoreOrchestratorTimers,
} from './syncOrchestrator.fixtures.js';

describe('orchestrateSync changeset recording', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('counts a filtered entity apart from errors, leaving the run successful', async () => {
    const config = makeConfig({
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }],
        fetchedCount: 2,
        filtered: [{ externalId: 'Q1459037', name: 'Royal Collection', why: { code: 'not-a-place-to-visit', evidence: {} } }],
      }),
    });

    await orchestrateSync(config, 1);

    // A collection answering a museum query is the filter working, not the run
    // breaking — status stays clean and the count lands in its own column
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ filtered: 1, errors: 0 }),
      undefined,
    );
  });

  it('keeps filtered entities visible in the changeset', async () => {
    const config = makeConfig({
      fetchItems: vi.fn().mockResolvedValue({
        items: [],
        fetchedCount: 1,
        filtered: [{ externalId: 'Q1459037', name: 'Royal Collection', why: { code: 'not-a-place-to-visit', evidence: {} } }],
      }),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded[0]).toMatchObject({
      changeType: 'filtered',
      externalId: 'Q1459037',
      nameSnapshot: 'Royal Collection',
      experienceId: null,
    });
  });

  it('refuses the rows a rule turned down, whatever the run\'s coverage was', async () => {
    // Unconditional by design: a coverage floor governs what silence means and
    // has nothing to say about an object the run named (ADR-0024).
    const config = makeConfig({
      fetchItems: vi.fn().mockResolvedValue({
        items: [],
        fetchedCount: 1,
        filtered: [{ externalId: 'Q6373', name: 'British Museum', why: { code: 'not-a-museum-class', evidence: {} } }],
      }),
    });

    await orchestrateSync(config, 1);

    expect(markRefused).toHaveBeenCalledWith(
      TEST_SOURCE_ID,
      [{ externalId: 'Q6373', name: 'British Museum', why: { code: 'not-a-museum-class', evidence: {} } }],
      false,
      // The run, named on the change it logs (#2650).
      42,
    );
  });

  it('keys the changeset entry to the row the refusal actually moved', async () => {
    (markRefused as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 6205, externalId: 'Q6373', name: 'British Museum' },
    ]);
    const config = makeConfig({
      fetchItems: vi.fn().mockResolvedValue({
        items: [],
        fetchedCount: 1,
        filtered: [{ externalId: 'Q6373', name: 'British Museum', why: { code: 'not-a-museum-class', evidence: {} } }],
      }),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded[0]).toMatchObject({ changeType: 'filtered', experienceId: 6205 });
  });

  it('does not sweep or restore for a source that fetches a published list', async () => {
    await orchestrateSync(makeConfig(), 1);

    expect(countAdmitted).not.toHaveBeenCalled();
    expect(restoreAdmission).not.toHaveBeenCalled();
    expect(markNotAdmitted).not.toHaveBeenCalled();
  });

  it('lets a run that both filters and admits a venue end with it admitted', async () => {
    // The ordering that carries weight. A venue can be named in the filtered
    // list and still be one the run admits — a fold cycle produces exactly
    // that — and the run's own admission has to be the answer that
    // stands, or the row ends the run hidden until the next one.
    const order: string[] = [];
    for (const [name, fn] of [
      ['refuse', markRefused], ['restore', restoreAdmission], ['sweep', markNotAdmitted],
    ] as const) {
      (fn as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        order.push(name);
        return [];
      });
    }

    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }],
        fetchedCount: 1,
        filtered: [{ externalId: '1', name: 'Item 1', why: { code: 'folded-into', evidence: { into: 'Q2' } } }],
      }),
    }), 1);

    expect(order).toEqual(['refuse', 'restore', 'sweep']);
    // And restore is asked about the very id that was refused.
    expect(restoreAdmission).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1'], false);
  });

  it('sweeps against the ids the run actually saw', async () => {
    await orchestrateSync(makeConfig({ recomputesMembership: true }), 1);

    expect(markNotAdmitted).toHaveBeenCalledWith(
      TEST_SOURCE_ID, ['1', '2'], { code: 'not-in-run', evidence: {} }, false, 42, undefined, [], new Map()
    );
  });

  it('writes why each row it did not name is out, and says it in the changeset (#3887)', async () => {
    const row = { externalId: 'Q658725', type: null, refusedFor: null };
    vi.mocked(unnamedRows).mockResolvedValueOnce([row]);
    vi.mocked(markNotAdmitted).mockResolvedValueOnce([{ id: 5, externalId: 'Q658725', name: 'State Art Gallery in Karlsruhe' }]);
    const reasons = new Map([['Q658725', why('no-famous-work', { works: [], editions: [], line: 22 })]]);
    const whyOut = vi.fn().mockResolvedValue(reasons);
    await orchestrateSync(makeConfig({
      recomputesMembership: true, fetchItems: vi.fn().mockResolvedValue({ items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }], fetchedCount: 2, whyOut }),
    }), 1);

    expect(whyOut).toHaveBeenCalledWith([row]);
    expect(vi.mocked(markNotAdmitted).mock.lastCall?.[7]).toBe(reasons);
    const written = vi.mocked(recordSyncChanges).mock.calls.flatMap(([changes]) => [...changes]);
    expect(written.find((change) => change.externalId === 'Q658725')?.error).toContain('no-famous-work');
  });

  it('sweeps all the same where the reasons could not be read: they cost the words alone (#3887)', async () => {
    vi.mocked(unnamedRows).mockResolvedValueOnce([{ externalId: 'Q658725', type: null, refusedFor: null }]);
    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }], fetchedCount: 2, whyOut: vi.fn().mockRejectedValue(new Error('no copy')),
      }),
    }), 1);

    expect(markNotAdmitted).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1', '2'], { code: 'not-in-run', evidence: {} }, false, 42, undefined, [], new Map());
  });

  it('still restores, but does not sweep, when a guard refuses', async () => {
    (admissionSweepSkipReason as ReturnType<typeof vi.fn>).mockReturnValue('run had 3 errors');

    await orchestrateSync(makeConfig({ recomputesMembership: true }), 1);

    // Restoring is safe on any run: it can only widen what a reader sees.
    // Sweeping on a broken run empties a catalogue.
    expect(restoreAdmission).toHaveBeenCalled();
    expect(markNotAdmitted).not.toHaveBeenCalled();
  });

  it('counts a swept row as filtered and records it against the row', async () => {
    (markNotAdmitted as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 6288, externalId: 'Q55685908', name: 'Roman Forum and the Palatine' },
    ]);

    await orchestrateSync(makeConfig({ recomputesMembership: true }), 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const swept = recorded.find((c: { externalId: string }) => c.externalId === 'Q55685908');
    expect(swept).toMatchObject({ changeType: 'filtered', experienceId: 6288 });
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success', expect.objectContaining({ filtered: 1 }), undefined,
    );
  });

  it('measures coverage against the rows that were there, not the ids offered', async () => {
    await orchestrateSync(makeConfig(), 1);

    // Counting the offered ids would fold in rows this run created, which only
    // ever lifts the ratio past the floor
    expect(countSeenAmongActive).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1', '2']);
  });

  it('measures coverage on every run, since none of them empties the source', async () => {
    // The exemption existed because a force run deleted the source first, so
    // the count would be zero against a pre-deletion denominator. Nothing
    // deletes now, and a run that skipped the floor could conclude that
    // everything it failed to fetch had been delisted.
    await orchestrateSync(makeConfig(), 1, { force: true } as never);

    expect(countSeenAmongActive).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1', '2']);
  });

  it('measures coverage before the run writes anything', async () => {
    const order: string[] = [];
    (countSeenAmongActive as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      order.push('count');
      return 2;
    });
    const config = makeConfig({
      processItem: vi.fn().mockImplementation(async () => {
        order.push('process');
        return processed('created');
      }),
    });

    await orchestrateSync(config, 1);

    // Counted afterwards, a created row and a row whose missing_since the run
    // just cleared both land in the numerator while the denominator never had
    // them
    expect(order[0]).toBe('count');
  });

  it('decides missing from the ids the run saw, not from the log stamp', async () => {
    await orchestrateSync(makeConfig(), 1, { dryRun: true });

    expect(flagMissingExperiences).toHaveBeenCalledWith(
      TEST_SOURCE_ID, 42, true, ['1', '2'],
    );
  });

  it('leaves a row it could not read as it is: neither swept nor flagged missing, nor re-admitted (#1462)', async () => {
    // A dig admitted by a live run whose item is newer than the subset's dump:
    // a run on the subset reads nothing about it, which says nothing about it.
    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }],
        fetchedCount: 2,
        unread: [{ externalId: 'Q9', name: 'A dig newer than the dump' }],
      }),
    }), 1);

    expect(flagMissingExperiences).toHaveBeenCalledWith(TEST_SOURCE_ID, 42, false, ['1', '2', 'Q9']);
    expect(markNotAdmitted).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1', '2', 'Q9'], { code: 'not-in-run', evidence: {} }, false, 42, undefined, [], new Map());
    expect(restoreAdmission).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1', '2'], false);
  });

  it('leaves the surroundings tier\'s admitted rows as they are when the run did not read that tier (#2178)', async () => {
    // The surroundings step switched off, or a run on the live service: no answer about the tier is not its refusal.
    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }],
        fetchedCount: 2,
        spareTier: 'surroundings',
      }),
    }), 1);

    expect(markNotAdmitted).toHaveBeenCalledWith(TEST_SOURCE_ID, ['1', '2'], { code: 'not-in-run', evidence: {} }, false, 42, 'surroundings', [], new Map());
    // And the floor's denominator leaves the tier out, so a surroundings-tier majority cannot skip the world tier's sweep.
    expect(countAdmitted).toHaveBeenCalledWith(TEST_SOURCE_ID, 'surroundings');
  });

  it('asks nothing about a pin of a tier the run did not read (#2178)', async () => {
    // A curator pinned a surroundings-tier row's admission; this pass skipped the surroundings step. The sweep spares the
    // row, and the pin's view is no view at all: nothing refused it, so nothing is asked again.
    vi.mocked(pinnedRows).mockResolvedValueOnce([{
      id: 9, externalId: 'Q9', name: 'Hirano Shrine', membershipId: 90,
      answer: 'admitted', answeredVerdict: 'admitted', answeredWhy: null, question: null, tier: 'surroundings',
    }]);
    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }],
        fetchedCount: 2,
        spareTier: 'surroundings',
      }),
    }), 1);

    expect(writePinQuestions).toHaveBeenCalledWith([], [], expect.anything(), false);
  });

  it('puts to a pin the reason the run knows for a row it did not name (#3887)', async () => {
    const studied = why('only-studied', { people: ['Stefan Zweig'] });
    vi.mocked(pinnedRows).mockResolvedValueOnce([{
      id: 9, externalId: 'Q9', name: 'A school in Vienna', membershipId: 90,
      answer: 'admitted', answeredVerdict: 'refused', answeredWhy: why('no-class'), question: null, tier: null,
    }]);
    vi.mocked(unnamedRows).mockResolvedValueOnce([{ externalId: 'Q9', type: null, refusedFor: null }]);
    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }], fetchedCount: 2, whyOut: vi.fn().mockResolvedValue(new Map([['Q9', studied]])),
      }),
    }), 1);

    expect(JSON.stringify(vi.mocked(writePinQuestions).mock.lastCall)).toContain(JSON.stringify(studied));
  });

  it('keeps the pin question about a row it could not read (#1462)', async () => {
    // The pin's view reads `swept` as "the run decided every row it did not
    // name"; a row the run could not read was not decided.
    vi.mocked(pinnedRows).mockResolvedValueOnce([{
      id: 9, externalId: 'Q9', name: 'A dig newer than the dump', membershipId: 90,
      answer: 'admitted', answeredVerdict: 'admitted', answeredWhy: null, question: null,
    }]);
    await orchestrateSync(makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({
        items: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }],
        fetchedCount: 2,
        unread: [{ externalId: 'Q9', name: 'A dig newer than the dump' }],
      }),
    }), 1);

    // Neither asked again nor settled: the run has no view of it.
    expect(writePinQuestions).toHaveBeenCalledWith([], [], expect.anything(), false);
  });

  it('counts an item the source offered but processing dropped as seen', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockResolvedValueOnce(processed('created'))
        .mockRejectedValueOnce(new Error('No valid coordinates')),
    });

    await orchestrateSync(config, 1);

    // Both ids reach the detector: the source listed them, so neither is missing
    expect(flagMissingExperiences).toHaveBeenCalledWith(
      TEST_SOURCE_ID, 42, false, ['1', '2'],
    );
  });

  it('flags missing objects when the guards allow it', async () => {
    (flagMissingExperiences as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{
      syncLogId: 42, experienceId: 77, externalId: '1234', nameSnapshot: 'Dresden Elbe Valley',
      changeType: 'missing', changedFields: null, significance: null, error: null,
    }]);

    await orchestrateSync(makeConfig(), 1);

    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ missing: 1 }),
      undefined,
    );
  });

  it('skips missing detection and records why', async () => {
    (missingDetectionSkipReason as ReturnType<typeof vi.fn>).mockReturnValueOnce('source is ranked');

    await orchestrateSync(makeConfig(), 1);

    expect(flagMissingExperiences).not.toHaveBeenCalled();
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ detectionSkippedReason: 'source is ranked' }),
      undefined,
    );
  });
});
