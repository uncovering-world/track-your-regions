import { describe, it, expect } from 'vitest';
import { dateOfStatement, madeDateOf, type StatedDate } from './statedDate.js';

/** A stated time as the subset or the query service hands it. */
const stated = (year: number, precision: number, { month = 0, day = 0, julian = false, circa = false } = {}): StatedDate => ({
  time: { year, month, day, precision }, julian, circa,
});

const NOW = new Date('2026-12-01T12:00:00Z');

describe('madeDateOf', () => {
  it('reads the Mona Lisa as Wikidata states it, 1503 to the decade (a reader sees "about 1503")', () => {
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
});
