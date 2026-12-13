/**
 * A list read as of a past year draws a place that moved since where it stood
 * then (#2893): the Arch of Neutrality as of 2005 at its central Ashgabat site.
 */

import { describe, it, expect } from 'vitest';
import { drawnWhereTheyStood, movedPlaceIds, pinsWhereTheyStood, withoutMovedPlaces } from './pastSites';

const ARCH = { id: 1575, longitude: 58.3333, latitude: 37.8822, stood_at: { longitude: 58.38, latitude: 37.9369 } };
const TOWER = { id: 7, longitude: 2.2945, latitude: 48.8584 };

describe('past sites (#2893)', () => {
  it('puts a moved place\'s own point at the site it stood at, and leaves every other row as it is', () => {
    const [arch, tower] = drawnWhereTheyStood([ARCH, TOWER]);
    expect([arch.longitude, arch.latitude]).toEqual([58.38, 37.9369]);
    expect(tower).toBe(TOWER);
  });

  it('takes a moved place out of today\'s batch of grounds, which stood elsewhere', () => {
    const batch = { 1575: ['today'], 7: ['tower'] };
    expect(withoutMovedPlaces(batch, [ARCH, TOWER])).toEqual({ 7: ['tower'] });
    expect(withoutMovedPlaces(batch, [TOWER])).toBe(batch);
  });

  it('moves a moved place\'s pin to where it stood, under its own row and under a whole that shows it', () => {
    const pin = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude, name: String(id) });
    // A whole (1) showing the Arch among its parts, beside the Eiffel Tower's own pin.
    const batch = { 1575: [pin(1575, 58.3333, 37.8822)], 1: [pin(1575, 58.3333, 37.8822), pin(9, 1, 1)], 7: [pin(7, 2.2945, 48.8584)] };
    const placed = pinsWhereTheyStood(batch, [ARCH, TOWER]);
    expect(placed[1575]).toEqual([pin(1575, 58.38, 37.9369)]);
    expect(placed[1]).toEqual([pin(1575, 58.38, 37.9369), pin(9, 1, 1)]);
    expect(placed[7]).toEqual(batch[7]);
    expect(pinsWhereTheyStood(batch, [TOWER])).toBe(batch);
  });

  it('names the places drawn at a past site, whose outline of today is not drawn', () => {
    expect([...movedPlaceIds([ARCH, TOWER])]).toEqual([1575]);
  });
});
