import { describe, expect, it } from 'vitest';
import { completionMessage } from './runLog.js';
import { recordItemOutcome } from './itemOutcome.js';
import type { ChangeRecord } from './changeRecorder.js';
import { makeConfig, makeProgress, processed } from './syncOrchestrator.fixtures.js';

/**
 * A work cast more than once gives each new cast a place of its own (ADR-0232
 * decision 4), and the run counts those places as created (#2790): run 1184
 * wrote Maman's four casts, the Burghers of Calais' three and the Gates of
 * Hell's one, and its line said "0 created".
 */

const NO_SKIPS = { withdrawal: null, admissionSweep: null };
const MAMAN_CASTS = [
  { experienceId: 71, externalId: 'Q180887$bilbao', name: 'Bilbao' },
  { experienceId: 72, externalId: 'Q180887$ottawa', name: null },
];

describe('the casts a run gives a place of their own (#2790)', () => {
  it('counts each as created and lists it in the changeset, its work unchanged', () => {
    const progress = makeProgress({ logId: 1184 });
    const changes: ChangeRecord[] = [];
    const maman = { ...processed('unchanged'), nameSnapshot: 'Maman', castsCreated: MAMAN_CASTS };

    recordItemOutcome(makeConfig(), { id: 'Q180887', name: 'Maman' }, maman, progress, changes);

    expect(progress).toMatchObject({ created: 2, unchanged: 1, castsCreated: { places: 2, works: 1 } });
    // A cast the source names nowhere for is called by its work, as its place is.
    expect(changes.map(change => [change.changeType, change.experienceId, change.externalId, change.nameSnapshot])).toEqual([
      ['created', 71, 'Q180887$bilbao', 'Bilbao'],
      ['created', 72, 'Q180887$ottawa', 'Maman'],
    ]);
  });

  it('counts them on a run with no log row too, and lists nothing', () => {
    const progress = makeProgress();
    const changes: ChangeRecord[] = [];
    recordItemOutcome(makeConfig(), { id: 'Q180887', name: 'Maman' }, { ...processed('unchanged'), castsCreated: MAMAN_CASTS }, progress, changes);
    expect(progress.created).toBe(2);
    expect(changes).toEqual([]);
  });

  it("says in the run's line that they are casts, and of how many works", () => {
    const casts = makeProgress({ created: 8, updated: 1, unchanged: 607, castsCreated: { places: 8, works: 3 } });
    expect(completionMessage(casts, 'success', NO_SKIPS)).toMatch(/^Complete: 8 created \(casts of 3 works\), 1 updated, 607 unchanged/);
    const beside = makeProgress({ created: 10, castsCreated: { places: 8, works: 3 } });
    expect(completionMessage(beside, 'success', NO_SKIPS)).toMatch(/^Complete: 10 created \(8 of them casts of 3 works\), 0 updated/);
    const one = makeProgress({ created: 1, castsCreated: { places: 1, works: 1 } });
    expect(completionMessage(one, 'success', NO_SKIPS)).toMatch(/^Complete: 1 created \(a cast of 1 work\), /);
  });

  it('says nothing of casts where the run created none', () => {
    expect(completionMessage(makeProgress({ created: 3 }), 'success', NO_SKIPS)).toMatch(/^Complete: 3 created, 0 updated/);
  });
});
