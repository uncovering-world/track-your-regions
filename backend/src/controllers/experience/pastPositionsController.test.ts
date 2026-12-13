/**
 * The curate dialog's word on a place's past positions (#2893): an earlier
 * site added by hand goes into the list in time order, and one taken off
 * leaves the rest; one already gone is said so.
 */

import { describe, expect, it } from 'vitest';
import type { SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { positionsAfter } from './pastPositionsController.js';

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
/** The Temple of Taffeh: in Nubia until 1960, then in a store until 1971. */
const NUBIA: SourcedPeriod = { from: null, ended: true, until: on(1960), ending: null, what: null, at: { lat: 23.6, lon: 32.9 } };
const STORE: SourcedPeriod = { from: on(1961), ended: true, until: on(1971), ending: null, what: null, at: { lat: 31.2, lon: 29.9 } };
const HELD = [{ id: 41, period: STORE }];

describe('positionsAfter (#2893)', () => {
  it('adds an earlier site in time order, as the curator gave it', () => {
    const next = positionsAfter(HELD, {
      act: 'add', latitude: 23.6, longitude: 32.9, from: null, until: { year: 1960, month: null, day: null }, reasonCode: 'place-history',
    });
    expect(next?.map((p) => [p.at, p.from?.year ?? null, p.until?.year])).toEqual([
      [{ lat: 23.6, lon: 32.9 }, null, 1960], [{ lat: 31.2, lon: 29.9 }, 1961, 1971],
    ]);
  });

  it('takes one off and keeps the rest, and says so where it is already gone', () => {
    const both = [{ id: 40, period: NUBIA }, ...HELD];
    expect(positionsAfter(both, { act: 'remove', positionId: 40, reasonCode: 'never-there' })).toEqual([STORE]);
    expect(positionsAfter(both, { act: 'remove', positionId: 99, reasonCode: 'never-there' })).toBeNull();
  });
});
