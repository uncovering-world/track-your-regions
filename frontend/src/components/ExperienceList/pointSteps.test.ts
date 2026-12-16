/**
 * The steps of an open part of Prehistoric Pile Dwellings around the Alps on
 * Switzerland's list (#1271): two parts in the region and eleven outside, ten
 * in Lombardy and one in Slovenia, a list long enough to draw groups.
 */

import { describe, expect, it } from 'vitest';
import { pointStepsOf } from './pointSteps';

const ZURICH = [1, 2].map(id => ({ id, in_region: true }));
const LOMBARDY = Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, in_region: false }));
const LJUBLJANA = { id: 30, in_region: false };
const PLACES = [...ZURICH, ...LOMBARDY, LJUBLJANA];

const PATHS = new Map<number, string | null>([
  ...ZURICH.map(p => [p.id, 'Europe > Switzerland > Zürich'] as const),
  ...LOMBARDY.map(p => [p.id, 'Europe > Italy > Lombardia'] as const),
  [LJUBLJANA.id, 'Europe > Slovenia > Ljubljana'],
]);

describe("an open part's steps", () => {
  it('walks the parts in the region from one of them, paths or none', () => {
    expect(pointStepsOf(PLACES, 1, 'Switzerland', undefined)).toEqual({ ids: [1, 2], within: 'in Switzerland' });
  });

  it("walks a part outside the region's group once the paths have arrived", () => {
    expect(pointStepsOf(PLACES, 12, 'Switzerland', PATHS)).toEqual({ ids: LOMBARDY.map(p => p.id), within: 'in Italy' });
  });

  it('offers no steps outside the region while the paths are not in hand, rather than a group of the unplaced (#657)', () => {
    // The card's read of its places pending or failed: every outside part
    // would otherwise read as placed in no region, Lombardy's and Slovenia's alike.
    expect(pointStepsOf(PLACES, 12, 'Switzerland', undefined)).toBeNull();
  });

  it('walks the parts placed nowhere as a group once the read says they are', () => {
    const unplaced = new Map(PATHS).set(LJUBLJANA.id, null);
    expect(pointStepsOf(PLACES, LJUBLJANA.id, 'Switzerland', unplaced))
      .toEqual({ ids: [LJUBLJANA.id], within: 'in Not placed in a region' });
  });
});
