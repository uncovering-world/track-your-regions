import { describe, it, expect } from 'vitest';
import { dateOfStatement, madeDateOf, type StatedDate } from './statedDate.js';
import { statedDateOf, type StatedTime } from './subset/standing.js';

/** A stated time as the subset or the query service hands it. */
const stated = (
  year: number, precision: number,
  { month = 0, day = 0, julian = false, circa = false, earliest = null as StatedTime | null } = {},
): StatedDate => ({ time: { year, month, day, precision }, julian, circa, earliest });

/** A year to the year, as a bound (`P1319`) states one. */
const toYear = (year: number): StatedTime => ({ year, month: 0, day: 0, precision: 9 });

const NOW = new Date('2026-12-01T12:00:00Z');

describe('madeDateOf', () => {
  it('reads a work stated to the decade and bounded by nothing as the decade', () => {
    expect(madeDateOf([stated(1503, 8)], NOW))
      .toEqual({ year: 1503, month: null, day: null, span: 'decade', circa: false });
  });

  it('reads the Rosetta Stone as 196 BC, to the year and nothing coarser', () => {
    expect(madeDateOf([stated(-196, 9)], NOW))
      .toEqual({ year: -196, month: null, day: null, span: null, circa: false });
  });

  it('reads a work stated to its century as the century, never as a year it was not given', () => {
    expect(madeDateOf([stated(1550, 7)], NOW))
      .toEqual({ year: 1550, month: null, day: null, span: 'century', circa: false });
    expect(madeDateOf([stated(1880, 8)], NOW)).toMatchObject({ span: 'decade' });
  });

  it('keeps circa as about', () => {
    expect(madeDateOf([stated(-100, 9, { circa: true })], NOW)).toMatchObject({ year: -100, circa: true });
  });

  it('reads a work older than any place, the Clacton Spear of 400,000 BC, which a place date refuses', () => {
    const spear = stated(-400000, 4);
    expect(madeDateOf([spear], NOW)).toEqual({ year: -400000, month: null, day: null, span: 'millennium', circa: false });
    expect(dateOfStatement(spear, 2026)).toBeNull();
    // And still nothing before the oldest tools.
    expect(madeDateOf([stated(-4000000, 3)], NOW)).toBeNull();
  });

  it('reads a day stated in the Julian calendar as the Gregorian day it is', () => {
    expect(madeDateOf([stated(1564, 11, { month: 2, day: 15, julian: true })], NOW))
      .toEqual({ year: 1564, month: 2, day: 25, span: null, circa: false });
  });

  it('takes the first inception a date can hold, and none where nothing can', () => {
    expect(madeDateOf([null, stated(2300, 9), stated(1830, 9)], NOW)).toMatchObject({ year: 1830 });
    expect(madeDateOf([], NOW)).toBeNull();
  });

  it('reads a date after AD 1000 stated coarser than a century as its year, an entry error', () => {
    expect(madeDateOf([stated(1920, 4)], NOW)).toEqual({ year: 1920, month: null, day: null, span: null, circa: false });
  });

  describe('a time coarser than a year, bounded by an earliest date (#2724)', () => {
    it('reads the Mona Lisa, the 1500s from 1503 to 1506, as about 1503', () => {
      expect(madeDateOf([stated(1503, 8, { earliest: toYear(1503) })], NOW))
        .toEqual({ year: 1503, month: null, day: null, span: null, circa: true });
    });

    it("reads the Prado's copy, the 16th century from 1507 to 1516, as about 1507", () => {
      expect(madeDateOf([stated(1511, 7, { month: 1, day: 1, earliest: toYear(1507) })], NOW))
        .toEqual({ year: 1507, month: null, day: null, span: null, circa: true });
    });

    it('reads the Coatlicue, 1487 to the millennium from 1487 to 1520, as about 1487, not as the year it was entered', () => {
      expect(madeDateOf([stated(1487, 6, { earliest: toYear(1487) })], NOW))
        .toEqual({ year: 1487, month: null, day: null, span: null, circa: true });
    });

    it('reads a bound stated to the day as its year', () => {
      expect(madeDateOf([stated(1050, 7, { earliest: { year: 1099, month: 6, day: 9, precision: 11 } })], NOW))
        .toEqual({ year: 1099, month: null, day: null, span: null, circa: true });
    });

    it('reads the time as stated where the bound is no year, or falls outside the period it states', () => {
      // Kecharis Monastery: the 11th century, from the 11th century.
      expect(madeDateOf([stated(1001, 7, { earliest: { year: 1001, month: 0, day: 0, precision: 7 } })], NOW))
        .toMatchObject({ year: 1001, span: 'century', circa: false });
      expect(madeDateOf([stated(1830, 8, { earliest: toYear(1790) })], NOW))
        .toEqual({ year: 1830, month: null, day: null, span: 'decade', circa: false });
    });

    it('reads a time stated to the year as stated, whatever its bounds', () => {
      expect(madeDateOf([stated(1831, 9, { earliest: toYear(1829) })], NOW))
        .toEqual({ year: 1831, month: null, day: null, span: null, circa: false });
    });

    it("reads the subset's statement: the Mona Lisa's inception with its bounds, as Wikidata holds it", () => {
      const julian = 'http://www.wikidata.org/entity/Q1985786';
      const date = statedDateOf({
        id: 'Q12418$1', value: { time: '+1503-00-00T00:00:00Z', precision: 8, calendarmodel: julian },
        qualifiers: {
          P1319: [{ time: '+1503-00-00T00:00:00Z', precision: 9, calendarmodel: julian }],
          P1326: [{ time: '+1506-00-00T00:00:00Z', precision: 9, calendarmodel: julian }],
        },
      });
      expect(date?.earliest).toEqual(toYear(1503));
      expect(date && dateOfStatement(date, 2026)).toMatchObject({ year: 1503, span: null, circa: true });
    });

    it('reads a statement from its bound to the year, not from a coarser one listed first, and from the earlier of two years', () => {
      const julian = 'http://www.wikidata.org/entity/Q1985786';
      const bounded = (...bounds: Array<[string, number]>) => statedDateOf({
        id: 'Q12418$1', value: { time: '+1503-00-00T00:00:00Z', precision: 8, calendarmodel: julian },
        qualifiers: { P1319: bounds.map(([time, precision]) => ({ time, precision, calendarmodel: julian })) },
      });
      const coarseFirst = bounded(['+1500-00-00T00:00:00Z', 8], ['+1503-00-00T00:00:00Z', 9]);
      expect(coarseFirst?.earliest).toEqual(toYear(1503));
      expect(coarseFirst && dateOfStatement(coarseFirst, 2026)).toMatchObject({ year: 1503, span: null, circa: true });
      expect(bounded(['+1507-00-00T00:00:00Z', 9], ['+1503-00-00T00:00:00Z', 9])?.earliest).toEqual(toYear(1503));
      expect(bounded(['+1500-00-00T00:00:00Z', 8])?.earliest).toMatchObject({ year: 1500, precision: 8 });
    });
  });
});
