import { describe, expect, it } from 'vitest';
import { inListOrder, partNumber, yearsByNumber } from './numbering.js';

/** What the numbers of a World Heritage site's parts say of when each joined (#3562, ADR-0322). */

describe('a part\'s number', () => {
  it('is its nomination\'s place among the decisions and its own place in the list', () => {
    expect(partNumber('598-007')).toEqual({ rank: 1, own: '007' });
    expect(partNumber('598bis-008')).toEqual({ rank: 2, own: '008' });
    expect(partNumber('1133quinquies-092')).toEqual({ rank: 5, own: '092' });
    expect(partNumber('1040rev-001')).toEqual({ rank: 1, own: '001' });
    expect(partNumber('430ter-012a')).toEqual({ rank: 3, own: '012a' });
    expect(partNumber('430xyz-001')?.rank).toBeNull();
    expect(partNumber('Q243')).toBeNull();
  });

  it('orders the list by the number and not by its letters', () => {
    expect(['012a', '100', '9', '012'].sort(inListOrder)).toEqual(['9', '012', '012a', '100']);
  });
});

const WHOLE = { whole: true };

describe('the years the numbers leave a part', () => {
  it('are one each on the Churches of Moldavia, whose older parts keep the older number', () => {
    expect(yearsByNumber(['598-006', '598-007', '598bis-008'], 1993, [2010], WHOLE)).toEqual({ years: [[1993], [1993], [2010]], unnamed: false });
  });

  it('are the first year for the one part under Wieliczka\'s older suffix, though the list was renumbered once', () => {
    expect(yearsByNumber(['32bis-001', '32ter-002', '32ter-003'], 1978, [2008, 2013], WHOLE).years).toEqual([[1978], [2013], [2013]]);
  });

  it('are open for the one part under the older suffix where another has left the list, perhaps the original', () => {
    expect(yearsByNumber(['32bis-002', '32ter-003'], 1978, [2008, 2013], { whole: false }).years).toEqual([[1978, 2008], [2013]]);
    expect(yearsByNumber(['598-002', '598bis-008'], 1993, [2010], { whole: false }).years).toEqual([[1993], [2010]]);
  });

  it('are those before the next decision where two or more parts share the older suffix', () => {
    expect(yearsByNumber(['9bis-001', '9bis-002', '9ter-003'], 1980, [1990, 2000], WHOLE).years).toEqual([[1980, 1990], [1980, 1990], [2000]]);
  });

  it('are all of them where one number stands for every part, as on Gaudí\'s works', () => {
    expect(yearsByNumber(['320-001', '320-004'], 1984, [2005], WHOLE)).toEqual({ years: [[1984, 2005], [1984, 2005]], unnamed: false });
  });

  it('are the site\'s own on the Savoy residences, which UNESCO decided on once', () => {
    expect(yearsByNumber(['823-001', '823bis-002'], 1997, [], WHOLE)).toEqual({ years: [[1997], [1997]], unnamed: false });
  });

  it('are open, with a decision unnamed, where Lima\'s suffix is a decision past UNESCO\'s years', () => {
    expect(yearsByNumber(['500ter-001', '500ter-002'], 1988, [1991], WHOLE)).toEqual({ years: [[1988, 1991], [1988, 1991]], unnamed: true });
    expect(yearsByNumber(['500-001', '500ter-002'], 1988, [1991], WHOLE)).toEqual({ years: [[1988, 1991], [1988, 1991]], unnamed: true });
  });

  it('are all of them where the suffixes run short of UNESCO\'s years, or one number is not read', () => {
    expect(yearsByNumber(['7-001', '7bis-002'], 1980, [1990, 2000], WHOLE).years).toEqual([[1980, 1990, 2000], [1980, 1990, 2000]]);
    expect(yearsByNumber(['7-001', 'Q243'], 1980, [1990], WHOLE).years).toEqual([[1980, 1990], [1980, 1990]]);
  });
});
