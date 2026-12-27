import { describe, expect, it } from 'vitest';
import { isListYear, thisListYear, wholeProgress } from './visits.js';

describe("a whole's count over its offered leaves (ADR-0206)", () => {
  it('reads the Struve Geodetic Arc after one station as 1 of 34', () => {
    expect(wholeProgress(1, 34, true)).toEqual({ visited: 1, total: 34 });
  });

  it('reads a whole visited with no offered leaf named as some of N places', () => {
    expect(wholeProgress(0, 34, true)).toEqual({ visited: null, total: 34 });
  });

  it('reads a whole the traveller has not been to as 0 of N', () => {
    expect(wholeProgress(0, 34, false)).toEqual({ visited: 0, total: 34 });
  });

  it('gives a whole with no offered leaf no count, visited or not', () => {
    expect(wholeProgress(0, 0, true)).toBeNull();
    expect(wholeProgress(0, 0, false)).toBeNull();
  });
});

describe('the years the lists can be read as of (#2653)', () => {
  it('takes an integer year from 1900 to this one', () => {
    const now = Date.UTC(2026, 11, 8);
    expect([1899, 1900, 2026, 2027, 1980.5].map(year => isListYear(year, now))).toEqual([false, true, true, false, false]);
  });

  it('counts this year in UTC, as the server does: just past midnight on 1 January in Berlin is still the old year', () => {
    const now = Date.UTC(2026, 11, 31, 23, 30);
    expect(thisListYear(now)).toBe(2026);
    expect(isListYear(2027, now)).toBe(false);
  });
});
