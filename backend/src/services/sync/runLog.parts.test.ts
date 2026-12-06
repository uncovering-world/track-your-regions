import { describe, expect, it } from 'vitest';
import { completionMessage } from './runLog.js';
import { recordItemOutcome } from './itemOutcome.js';
import type { ChangeRecord } from './changeRecorder.js';
import { makeConfig, makeProgress, processed } from './syncOrchestrator.fixtures.js';

/**
 * A serial site's new list line is a part of its own, a place the World
 * Heritage run creates, and the run counts it as created (#2652): run 1194
 * wrote 174 parts in 85 sites, and its line said "0 created".
 */

const NO_SKIPS = { withdrawal: null, admissionSweep: null };

describe('the parts a World Heritage run creates (#2652)', () => {
  it('counts each as created, its site as it was, and lists no row of its own', () => {
    const progress = makeProgress({ logId: 1194 });
    const changes: ChangeRecord[] = [];
    const site = { ...processed('unchanged'), nameSnapshot: 'Getbol, Korean Tidal Flats', partsCreated: 2 };

    recordItemOutcome(makeConfig(), { id: '1591', name: 'Getbol, Korean Tidal Flats' }, site, progress, changes);

    expect(progress).toMatchObject({ created: 2, unchanged: 1, partsCreated: { places: 2, sites: 1 } });
    // The site's own row names the new lines among its contents; no part has a row beside it.
    expect(changes.filter(change => change.changeType === 'created')).toEqual([]);
  });

  it("says in the run's line that they are parts, and of how many sites", () => {
    const parts = makeProgress({ created: 174, unchanged: 1100, partsCreated: { places: 174, sites: 85 } });
    expect(completionMessage(parts, 'success', NO_SKIPS)).toMatch(/^Complete: 174 created \(parts of 85 sites\), 0 updated, 1100 unchanged/);
    const beside = makeProgress({ created: 3, partsCreated: { places: 1, sites: 1 } });
    expect(completionMessage(beside, 'success', NO_SKIPS)).toMatch(/^Complete: 3 created \(1 of them a part of 1 site\), /);
  });
});
