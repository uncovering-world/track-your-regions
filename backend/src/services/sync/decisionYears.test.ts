import { describe, expect, it } from 'vitest';
import { startOfNewLine } from './componentListingStarts.js';
import { decisionYears, latestExtension } from './decisionYears.js';

/** The years of a site's decisions off the dataset, and what a run says by them of a line it did not hold (#2662). */

const latest = (record: Parameters<typeof decisionYears>[0]) => latestExtension(decisionYears(record), 2026);

describe('the decisions of a site', () => {
  it('are its inscription and every year after it, each once', () => {
    expect(decisionYears({ date_inscribed: '1993', secondary_dates: '1993, 2015' })).toEqual({ inscribed: 1993, later: [2015] });
    expect(decisionYears({ date_inscribed: 2007, secondary_dates: '2021,2011, 2017,2011,2007' })).toEqual({ inscribed: 2007, later: [2011, 2017, 2021] });
  });

  it('are not known where the record leaves a field out', () => {
    expect(decisionYears({ date_inscribed: '1983' })).toBeUndefined();
    expect(decisionYears({ secondary_dates: '1983' })).toBeUndefined();
  });

  it('end in the latest one, recent in its year and the next', () => {
    expect(latest({ date_inscribed: '1993', secondary_dates: '1993, 2015' })).toEqual({ year: 2015, recent: false });
    expect(latest({ date_inscribed: '2021', secondary_dates: '2021, 2025' })).toEqual({ year: 2025, recent: true });
    expect(latest({ date_inscribed: '1983', secondary_dates: null })).toBeNull();
    expect(latest({ date_inscribed: '1983' })).toBeUndefined();
  });
});

describe('a line the site did not hold', () => {
  it('came with a decision just taken where the list was held and lost no line, and is not known elsewhere', () => {
    const recent = { year: 2027, recent: true };
    expect(startOfNewLine(recent, { held: true, loses: false })).toEqual({ year: 2027, basis: 'arrival' });
    expect(startOfNewLine(recent, { held: false, loses: false })).toBe('not-known');
    expect(startOfNewLine(recent, { held: true, loses: true })).toBe('not-known');
    expect(startOfNewLine({ year: 2015, recent: false }, { held: true, loses: false })).toBe('not-known');
  });

  it('came with a site of one decision', () => {
    expect(startOfNewLine(null, { held: true, loses: false })).toBeNull();
    expect(startOfNewLine(undefined, { held: true, loses: false })).toBeNull();
  });
});
