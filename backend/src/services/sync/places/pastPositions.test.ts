import { describe, expect, it } from 'vitest';
import type { StatedCoordinate } from '../subset/standing.js';
import { pastPositionsOf } from './pastPositions.js';

/**
 * #2893: a place's past positions as its item states them, on the items the
 * measurement on the development catalogue found (2026-12-12): the Arch of
 * Neutrality (Q2564552), the Temple of Taffeh, Nelson's Pillar and the Temple
 * of Ellesyia.
 */

const TODAY = { year: 2026, month: 12, day: 13 };
const time = (year: number, precision = 9) => ({
  time: { year, month: precision >= 10 ? 12 : 0, day: precision >= 11 ? 12 : 0, precision }, julian: false,
});
const coordinate = (lat: number, lon: number, over: Partial<StatedCoordinate> = {}): StatedCoordinate =>
  ({ lat, lon, statement: `Q2564552-${lat}`, from: null, ended: false, until: null, ...over });

const ARCH_TODAY = coordinate(37.8822, 58.3333, { from: time(2010) });
const ARCH_BEFORE = coordinate(37.9369, 58.38, { from: time(1998, 11), ended: true, until: time(2010) });

describe('a place\'s past positions from its item (#2893)', () => {
  it('reads the Arch of Neutrality\'s central Ashgabat site, from 12 December 1998 until 2010', () => {
    const [position, ...rest] = pastPositionsOf([ARCH_TODAY, ARCH_BEFORE], TODAY);
    expect(rest).toEqual([]);
    expect(position).toMatchObject({
      ended: true, at: { lat: 37.9369, lon: 58.38 },
      from: { year: 1998, month: 12, day: 12, property: 'P580' },
      until: { year: 2010, month: null, property: 'P582' },
    });
  });

  it('reads nothing where the item states no site it stands at now: Nelson\'s Pillar, the Temple of Ellesyia', () => {
    expect(pastPositionsOf([coordinate(53.3498, -6.2603, { ended: true, until: time(1966) })], TODAY)).toEqual([]);
  });

  it('reads nothing of a dated coordinate within 10 m of the one that holds now: the same spot, restated', () => {
    expect(pastPositionsOf([ARCH_TODAY, coordinate(37.88225, 58.3333, { ended: true, until: time(2010) })], TODAY)).toEqual([]);
  });

  it('reads nothing of an end time with no date', () => {
    expect(pastPositionsOf([ARCH_TODAY, coordinate(37.9369, 58.38, { ended: true })], TODAY)).toEqual([]);
  });

  it('reads nothing of an old site whose start is stated as a date no calendar has, rather than an unknown start', () => {
    const february30 = { time: { year: 1998, month: 2, day: 30, precision: 11 }, julian: false };
    expect(pastPositionsOf([ARCH_TODAY, { ...ARCH_BEFORE, from: february30 }], TODAY)).toEqual([]);
  });

  it('reads nothing of an old site at Null Island or off the planet, which no past position may hold', () => {
    expect(pastPositionsOf([ARCH_TODAY, coordinate(0, 0, { ended: true, until: time(2010) })], TODAY)).toEqual([]);
    expect(pastPositionsOf([ARCH_TODAY, coordinate(97.5, 58.38, { ended: true, until: time(2010) })], TODAY)).toEqual([]);
  });

  it('reads nothing where the only coordinate that holds now is Null Island, and still reads a distant one', () => {
    expect(pastPositionsOf([coordinate(0, 0), ARCH_BEFORE], TODAY)).toEqual([]);
    expect(pastPositionsOf([coordinate(0, 0), ARCH_TODAY, ARCH_BEFORE], TODAY)).toHaveLength(1);
  });

  it('reports no list the rule refuses: two old sites that overlap', () => {
    const second = coordinate(37.95, 58.39, { from: time(2005), ended: true, until: time(2009) });
    expect(pastPositionsOf([ARCH_TODAY, ARCH_BEFORE, second], TODAY)).toEqual([]);
  });

  it('reports no list whose overlap a site dated to a year alone sits between', () => {
    const day = (year: number, month: number, d: number) => ({ time: { year, month, day: d, precision: 11 }, julian: false });
    const first = coordinate(37.95, 58.39, { from: time(1999), ended: true, until: day(2000, 12, 31) });
    const middle = coordinate(37.96, 58.4, { from: time(2000), ended: true, until: time(2000) });
    const last = coordinate(37.97, 58.41, { from: day(2000, 1, 1), ended: true, until: time(2009) });
    expect(pastPositionsOf([ARCH_TODAY, first, middle, last], TODAY)).toEqual([]);
  });

  it('orders two old sites by their end: the Temple of Taffeh in Nubia, then in a store, then in Leiden', () => {
    const nubia = coordinate(23.6, 32.9, { ended: true, until: time(1960) });
    const store = coordinate(31.2, 29.9, { from: time(1961), ended: true, until: time(1971) });
    const leiden = coordinate(52.1601, 4.4852, { from: time(1979) });
    expect(pastPositionsOf([leiden, store, nubia], TODAY).map((p) => p.until?.year)).toEqual([1960, 1971]);
  });
});
