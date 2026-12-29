/**
 * Tests for what the changeset records of a run: the rows it counts and the
 * rows it leaves out, a failed item, a curated conflict and the value the
 * source proposed for it, and what a row is called when only its contents
 * moved or it came back from missing.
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

import { why } from '@tyr/shared/admission';
import { orchestrateSync } from './syncOrchestrator.js';
import { markNotAdmitted, markRefused } from './admission.js';
import { updateSyncLog } from './syncUtils.js';
import { recordSyncChanges } from './changeRecorder.js';
import { missingDetectionSkipReason } from './missingDetection.js';
import { UnplaceableRecord } from './itemOutcome.js';
import {
  processed, makeConfig, resetOrchestratorMocks, restoreOrchestratorTimers,
} from './syncOrchestrator.fixtures.js';

describe('orchestrateSync changeset recording', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('writes a refusal that stands with no changeset row, and keeps a new one (#2650)', async () => {
    // A wayside shrine the source refused before, under the bars again; a church the rule refuses now.
    const shrine = { externalId: 'Q9870106', name: 'Wayside shrine', why: why('below-world-bars', { editions: 3 }), standing: true as const };
    const church = { externalId: 'Q9870107', name: 'Village church', why: why('not-this-kind', { class: 'Q16970' }) };
    const config = makeConfig({
      recomputesMembership: true,
      fetchItems: vi.fn().mockResolvedValue({ items: [{ id: '1', name: 'Item 1' }], fetchedCount: 1, filtered: [shrine, church] }),
    });

    await orchestrateSync(config, 1);

    // Both are written, and the sweep leaves both to their rules.
    expect(vi.mocked(markRefused)).toHaveBeenCalledWith(config.sourceId, [shrine, church], false, 42);
    expect(vi.mocked(markNotAdmitted).mock.calls[0][6]).toEqual(['Q9870106', 'Q9870107']);
    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0] as { externalId: string; changeType: string }[];
    expect(recorded.filter((c) => c.changeType === 'filtered').map((c) => c.externalId)).toEqual(['Q9870107']);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success', expect.objectContaining({ filtered: 1 }), undefined);
  });

  it('records what an admitted row holds under an id the run names again only as a refusal that stands (#2650)', async () => {
    // A chapel the source refused before, named again under the bars, that an admitted basilica holds.
    const chapel = { externalId: 'Q9870117', name: 'A chapel', why: why('below-world-bars', { editions: 2 }), standing: true as const };
    const held = { externalId: 'Q9870117', name: 'A chapel', why: why('inside-a-venue', { container: 'Q9870118' }) };
    const config = makeConfig({
      fetchItems: vi.fn().mockResolvedValue({ items: [{ id: '1', name: 'Item 1' }], fetchedCount: 1, filtered: [chapel], refusedContents: [held] }),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0] as { externalId: string; changeType: string; error: string }[];
    expect(recorded.filter((c) => c.changeType === 'filtered').map((c) => c.externalId)).toEqual(['Q9870117']);
  });

  it('names an object once where the rule refused it as a row and that refusal stood (#2688)', async () => {
    // A chapel the rule refused before for the same reason, which an admitted basilica also holds.
    const chapel = { externalId: 'Q9870119', name: 'A chapel', why: why('not-this-kind', { class: 'Q108325' }) };
    const held = { externalId: 'Q9870119', name: 'A chapel', why: why('inside-a-venue', { container: 'Q9870118' }) };
    vi.mocked(markRefused).mockResolvedValueOnce([{ id: 7, externalId: 'Q9870119', name: 'A chapel', stood: true }]);
    const config = makeConfig({
      fetchItems: vi.fn().mockResolvedValue({ items: [{ id: '1', name: 'Item 1' }], fetchedCount: 1, filtered: [chapel], refusedContents: [held] }),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0] as { externalId: string; changeType: string }[];
    expect(recorded.filter((c) => c.changeType === 'filtered')).toEqual([]);
  });

  it('counts unchanged rows separately from updated ones', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockResolvedValueOnce(processed('updated'))
        .mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    expect(updateSyncLog).toHaveBeenCalledWith(42,
      'success',
      expect.objectContaining({ created: 0, updated: 1, unchanged: 1 }),
      undefined,
    );
  });

  it('does not record unchanged rows in the changeset', async () => {
    const config = makeConfig({
      processItem: vi.fn()
        .mockResolvedValueOnce(processed('created'))
        .mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toHaveLength(1);
    expect(recorded[0].changeType).toBe('created');
  });

  it('records a failed item with its error and no experience id', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockRejectedValue(new Error('No valid coordinates')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded[0]).toMatchObject({
      changeType: 'failed',
      experienceId: null,
      error: 'No valid coordinates',
    });
  });

  it('filters a record with nothing to place, and lets missing detection run (#1814)', async () => {
    // A Wikidata item whose coordinate is Point(0 0), read from nothing (#2766).
    const config = makeConfig({
      processItem: vi.fn().mockRejectedValue(new UnplaceableRecord('The source puts this record at 0°, 0°')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded[0]).toMatchObject({
      changeType: 'filtered',
      experienceId: null,
      error: 'no-coordinate',
    });
    expect(vi.mocked(missingDetectionSkipReason)).toHaveBeenCalledWith(expect.objectContaining({ errors: 0 }));
  });

  it('counts a failed item as an error, which stops missing detection', async () => {
    const config = makeConfig({ processItem: vi.fn().mockRejectedValue(new Error('No valid coordinates')) });

    await orchestrateSync(config, 1);

    // Both of the fixture's items fail.
    expect(vi.mocked(missingDetectionSkipReason)).toHaveBeenCalledWith(expect.objectContaining({ errors: 2 }));
  });

  it('counts curated conflicts across the run', async () => {
    const conflicted = processed('unchanged');
    conflicted.changeSet.curatedConflicts = [
      { field: 'name', old: 'ours', new: 'theirs', significance: 'major', curatedConflict: true, held: false },
    ];
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValue(conflicted),
    });

    await orchestrateSync(config, 1);

    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ curatedConflicts: 2 }),
      undefined,
    );
  });

  it('stores the value the source proposed for a curated field', async () => {
    const conflicted = processed('unchanged');
    const conflict = {
      field: 'name', old: 'ours', new: 'theirs', significance: 'major' as const,
      curatedConflict: true, held: false,
    };
    conflicted.changeSet.curatedConflicts = [conflict];
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValue(conflicted),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toHaveLength(2);
    expect(recorded[0]).toMatchObject({ changeType: 'conflict' });
    expect(recorded[0].changedFields).toEqual([conflict]);
  });

  it('calls a row with both a claim and a contents move a conflict, not a contents row', async () => {
    const both = processed('unchanged');
    both.changeSet.curatedConflicts = [
      { field: 'name', old: 'ours', new: 'theirs', significance: 'major', curatedConflict: true, held: false },
    ];
    both.contents = { locations: { added: [{ name: 'A new part', ref: '1239-008' }], withdrawn: [], returned: [], changed: [] } };
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(both).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    // The claim is the half a curator has to answer; the delta raises no question and
    // travels in its own column either way. So the unanswered thing names the row.
    expect(recorded[0].changeType).toBe('conflict');
    expect(recorded[0].contents.locations.added[0].ref).toBe('1239-008');
  });

  it('calls a row that returned and gained a part returned, not a contents row', async () => {
    const both = processed('unchanged');
    both.returnedFromMissing = true;
    both.contents = { treasures: { added: [{ name: 'The Night Watch', ref: 'Q219831' }], withdrawn: [], returned: [], changed: [] } };
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(both).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    // An object back in the source's list is the larger fact about the object, and it
    // is the one a reader of the report goes looking for by type.
    expect(recorded[0].changeType).toBe('returned');
  });

  it('records what the after-items step withdrew at a place it did not process as that place\'s contents row (#3236)', async () => {
    const withdrawn = [{ name: 'The Night Watch', ref: 'Q219831' }];
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValue(processed('unchanged')),
      afterItems: vi.fn().mockResolvedValue([
        { experienceId: 77, externalId: 'Q1820897', nameSnapshot: 'Amsterdam Museum',
          contents: { treasures: { added: [], withdrawn, returned: [], changed: [] } } },
        { experienceId: 78, externalId: 'Q963954', nameSnapshot: 'Scrovegni Chapel',
          contents: { treasures: { added: [], withdrawn: [], returned: [], changed: [] } } },
      ]),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toEqual([expect.objectContaining({
      experienceId: 77, externalId: 'Q1820897', nameSnapshot: 'Amsterdam Museum', changeType: 'contents',
      contents: { treasures: { added: [], withdrawn, returned: [], changed: [] } },
    })]);
  });

  it('records a work field the after-items step held at a place as that place\'s held row, and counts it (#3236)', async () => {
    // The same word and counter as a processed museum's row holding the same proposal.
    const changed = [{
      item: { name: 'Lamentation', ref: 'Q2063366' },
      fields: [{ field: 'name', old: 'Compianto', new: 'Lamentation', significance: 'minor' as const, curatedConflict: false, held: true }],
    }];
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValue(processed('unchanged')),
      afterItems: vi.fn().mockResolvedValue([
        { experienceId: 78, externalId: 'Q963954', nameSnapshot: 'Scrovegni Chapel',
          contents: { treasures: { added: [], withdrawn: [], returned: [], changed } } },
      ]),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toEqual([expect.objectContaining({ experienceId: 78, changeType: 'held' })]);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success', expect.objectContaining({ held: 1 }), undefined);
  });

  it('puts what the after-items step changed on the row the place has already (#3741)', async () => {
    const changed = [{
      item: { name: 'Rahotep', ref: 'Q106224142' },
      fields: [{ field: 'name', old: 'Rahotep', new: 'Rahotep and Nofret', significance: 'minor' as const, curatedConflict: false, held: true }],
    }];
    const read = processed('updated');
    read.contents = { treasures: { added: [{ name: 'Narmer Palette', ref: 'Q219831' }], withdrawn: [], returned: [], changed: [] } };
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(read).mockResolvedValue(processed('unchanged')),
      afterItems: vi.fn().mockResolvedValue([
        { experienceId: read.experienceId, externalId: 'Q201219', nameSnapshot: 'Egyptian Museum',
          contents: { treasures: { added: [], withdrawn: [], returned: [], changed } } },
      ]),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toEqual([expect.objectContaining({
      experienceId: read.experienceId, changeType: 'held',
      contents: { treasures: { added: [{ name: 'Narmer Palette', ref: 'Q219831' }], withdrawn: [], returned: [], changed } },
    })]);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success', expect.objectContaining({ held: 1 }), undefined);
  });

  it("says a later step's failure on the row the place has, which keeps what it asks (#3741)", async () => {
    const read = processed('updated');
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(read).mockResolvedValue(processed('unchanged')),
      afterItems: vi.fn().mockResolvedValue([
        { experienceId: read.experienceId, externalId: 'Q201219', nameSnapshot: 'Egyptian Museum', error: 'deadlock' },
      ]),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toEqual([expect.objectContaining({ experienceId: read.experienceId, changeType: 'updated', error: 'deadlock' })]);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'partial', expect.objectContaining({ errors: 1 }), expect.anything());
  });

  it('counts a place the after-items step failed to write as a failed item, and the run is no success (#3236)', async () => {
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValue(processed('unchanged')),
      afterItems: vi.fn().mockResolvedValue([
        { experienceId: 77, externalId: 'Q1820897', nameSnapshot: 'Amsterdam Museum', error: 'deadlock detected' },
        { experienceId: 78, externalId: 'Q963954', nameSnapshot: 'Scrovegni Chapel',
          contents: { treasures: { added: [{ name: 'The Tribute Money', ref: 'Q1194409' }], withdrawn: [], returned: [], changed: [] } } },
      ]),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toEqual([
      expect.objectContaining({
        experienceId: 77, externalId: 'Q1820897', nameSnapshot: 'Amsterdam Museum', changeType: 'failed', error: 'deadlock detected',
      }),
      expect.objectContaining({ experienceId: 78, changeType: 'contents' }),
    ]);
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'partial', expect.objectContaining({ errors: 1 }),
      [{ externalId: 'Q1820897', error: 'deadlock detected' }]);
  });

  it('leaves an unchanged row unrecorded when its contents did not move either', async () => {
    const quiet = processed('unchanged');
    quiet.contents = { locations: { added: [], withdrawn: [], returned: [] , changed: [] } };
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(quiet).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    // A writer reports an empty delta on every quiet object, and there are 1235
    // of those in a UNESCO run. Storing them would be the noise ADR-0020
    // rejected, wearing a new field's clothes.
    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toEqual([]);
  });

  it('counts a contents-only change as unchanged, because nothing about the row changed', async () => {
    const gained = processed('unchanged');
    gained.contents = { treasures: { added: [{ name: 'The Night Watch', ref: 'Q219831' }], withdrawn: [], returned: [], changed: [] } };
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(gained).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    // `total_updated` counts rows that actually changed, and this one did not —
    // the museum did. Same rule a held row follows (#519): stored, not counted.
    expect(updateSyncLog).toHaveBeenCalledWith(42, 'success',
      expect.objectContaining({ updated: 0, unchanged: 2 }),
      undefined,
    );
  });

  it('carries the contents delta on a row it was already recording', async () => {
    const changed = processed('updated');
    changed.contents = {
      locations: { added: [], withdrawn: [{ name: 'Bilbao Fine Arts Museum', ref: 'Q127064' }], returned: [], changed: [] },
    };
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(changed).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    // The two facts are independent: a run can rewrite a description and drop a
    // point in the same pass, and reading one off the other's presence would
    // lose whichever came second.
    expect(recorded[0].changeType).toBe('updated');
    expect(recorded[0].contents.locations.withdrawn[0].ref).toBe('Q127064');
  });

  it('records a return even when the row came back byte-identical', async () => {
    const returned = processed('unchanged');
    returned.returnedFromMissing = true;
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(returned).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded).toHaveLength(1);
    expect(recorded[0].changeType).toBe('returned');
  });

  it('reports a row the source produced again as returned', async () => {
    const returned = processed('updated');
    returned.returnedFromMissing = true;
    const config = makeConfig({
      processItem: vi.fn().mockResolvedValueOnce(returned).mockResolvedValueOnce(processed('unchanged')),
    });

    await orchestrateSync(config, 1);

    const recorded = (recordSyncChanges as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(recorded[0].changeType).toBe('returned');
  });
});
