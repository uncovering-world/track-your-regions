import { describe, expect, it, vi } from 'vitest';
import { PLACE_STOOD } from '@tyr/shared/lifetime';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { HeldPeriods, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { decideSpot } from './spotStanding.js';

vi.mock('../../db/index.js', () => ({ pool: {} }));

/** A house destroyed on a day nobody knows, as Monuments & memorials reads it. */
const DESTROYED: SourcedPeriod = { from: null, ended: true, until: null, ending: 'destroyed', what: null };
const gone: HeldPeriods = { periods: [DESTROYED], sourceId: 6, decidedBy: null };
const opened = (refusedBy?: 'run' | 'curator') => decideSpot({
  stored: { [PLACE_STOOD]: gone }, storedMembership: undefined,
  memberships: [{ kindId: 6, dated: true }, { kindId: FAMOUS_PEOPLES_PLACES_KIND_ID, dated: false, ...(refusedBy ? { refusedBy } : {}) }],
})?.write[PLACE_STOOD];

describe('the place as a run of its kind opens it (ADR-0293 decision 8)', () => {
  it('is open again, one an earlier run took off the list too', () => {
    const open = [{ ...DESTROYED, ended: false, ending: null }];
    expect(opened()).toEqual(open);
    expect(opened('run')).toEqual(open);
  });

  it('stays gone where a curator keeps it out of the kind', () => {
    expect(opened('curator')).toBeUndefined();
  });
});
