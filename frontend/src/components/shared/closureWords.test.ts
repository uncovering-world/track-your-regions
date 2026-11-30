/**
 * The marks' words (#2649, mock V3): the Pergamon Museum closed until 2027,
 * Turku Cathedral until December 2028, a closure with no end "for now"; Verla
 * open from May to September, and "Usually …" only where a curator said the
 * months shift. And the history's lines for the acts on them.
 */

import { describe, expect, it } from 'vitest';
import { monthNames } from '../../utils/dateFormat';
import { closureAheadLabel, closureLabel, closureReason, seasonLabel } from './closureWords';
import { formatClosureChanged, formatSeasonChanged, formatTimeProposalAnswered } from './closureLogWords';

const months = monthNames();

describe('closureLabel', () => {
  it('reads the Pergamon Museum closed until 2027, a year with no month', () => {
    expect(closureLabel({ until: { year: 2027, month: null, day: null }, why: 'renovation' })).toBe('Closed until 2027');
  });

  it("reads Turku Cathedral to its month, December 2028, though OpenStreetMap gave the day", () => {
    expect(closureLabel({ until: { year: 2028, month: 12, day: 2 }, why: null })).toBe(`Closed until ${months[11]} 2028`);
  });

  it('reads a closure with no known end as closed for now', () => {
    expect(closureLabel({ until: null, why: null })).toBe('Closed for now');
  });
});

describe('closureAheadLabel', () => {
  it('reads a confirmed closure that has not begun by its two months, or its start alone', () => {
    expect(closureAheadLabel({ year: 2027, month: 3 }, { year: 2027, month: 6 }))
      .toBe(`Closed from ${months[2]} 2027 until ${months[5]} 2027`);
    expect(closureAheadLabel({ year: 2027, month: 3 }, null)).toBe(`Closed from ${months[2]} 2027`);
  });
});

describe('closureReason', () => {
  it('names the reason in the tooltip, and nothing where none was said or it is "other"', () => {
    expect(closureReason({ until: null, why: 'renovation' })).toBe('Closed for renovation.');
    expect(closureReason({ until: null, why: null })).toBeNull();
    expect(closureReason({ until: null, why: 'other' })).toBeNull();
  });
});

describe('seasonLabel', () => {
  it('reads Verla as open from May to September', () => {
    expect(seasonLabel({ from_month: 5, until_month: 9, shifts: false })).toBe(`Open from ${months[4]} to ${months[8]}`);
  });

  it('says "Usually" only where a curator marked that the months shift', () => {
    expect(seasonLabel({ from_month: 5, until_month: 9, shifts: true })).toBe(`Usually open from ${months[4]} to ${months[8]}`);
  });
});

describe("the history's lines", () => {
  it('reads a confirmed closure, a refused season and a curator\'s note', () => {
    expect(formatTimeProposalAnswered({ answer: 'yes', what: 'closure', until: { year: 2027, month: null, day: null } }))
      .toBe('Closed until 2027, from OpenStreetMap');
    expect(formatTimeProposalAnswered({ answer: 'no', what: 'season', note: 'open all year since 2024' }))
      .toBe("OpenStreetMap's season refused — “open all year since 2024”");
    expect(formatTimeProposalAnswered({ answer: 'yes', what: 'season', fromMonth: 5, untilMonth: 9, shifts: false }))
      .toBe(`Open from ${months[4]} to ${months[8]}, from OpenStreetMap`);
  });

  it('reads an ended closure, one taken off and a corrected season', () => {
    expect(formatClosureChanged({ act: 'end' })).toBe('Closure ended');
    expect(formatClosureChanged({ act: 'end', removed: true })).toBe('Closure taken off: it was never closed');
    expect(formatSeasonChanged({ act: 'correct', fromMonth: 6, untilMonth: 10, shifts: true }))
      .toBe(`Season corrected: usually open from ${months[5]} to ${months[9]}`);
    expect(formatSeasonChanged({ act: 'remove' })).toBe('Season removed');
  });
});
