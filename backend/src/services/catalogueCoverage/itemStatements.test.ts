import { describe, expect, it } from 'vitest';
import { edtfOf, namedIds, statementLines, type StatementEntity } from './itemStatements.js';

describe('edtfOf', () => {
  it('writes a Wikidata time at its precision in the model\'s EDTF subset', () => {
    expect(edtfOf({ time: '+1855-00-00T00:00:00Z', precision: 9 })).toBe('1855');
    expect(edtfOf({ time: '+2009-10-16T00:00:00Z', precision: 10 })).toBe('2009-10');
    expect(edtfOf({ time: '+2009-10-16T00:00:00Z', precision: 11 })).toBe('2009-10-16');
    expect(edtfOf({ time: '+1840-00-00T00:00:00Z', precision: 8 })).toBe('184X');
    expect(edtfOf({ time: '-0080-00-00T00:00:00Z', precision: 9 })).toBe('-0080');
    expect(edtfOf({ time: '-1345-00-00T00:00:00Z', precision: 9 })).toBe('-1345');
  });

  it('names a century with the year Wikidata holds, and leaves a millennium as it came', () => {
    expect(edtfOf({ time: '+1850-00-00T00:00:00Z', precision: 7 })).toBe('18XX (Wikidata\'s year 1850)');
    expect(edtfOf({ time: '+2000-00-00T00:00:00Z', precision: 6 })).toBe('(+2000-00-00T00:00:00Z, precision 6)');
  });
});

/** The bust of Nefertiti as Wikidata shapes it, cut to two statements. */
const BUST: StatementEntity = {
  labels: { en: { value: 'Bust of Queen Nefertiti' } },
  sitelinks: { enwiki: { title: 'Nefertiti Bust' } },
  claims: {
    P195: [{
      mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q254156' } } },
      rank: 'preferred',
      qualifiers: { P580: [{ snaktype: 'value', datavalue: { type: 'time', value: { time: '+1924-00-00T00:00:00Z', precision: 9 } } }] },
      references: [{ snaks: { P143: [{ snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q48183' } } }] } }],
    }],
    P170: [{ mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q312353' } } } }],
    P18: [{ mainsnak: { snaktype: 'value', datavalue: { type: 'string', value: 'Nofretete.jpg' } } }],
  },
};

describe('statementLines', () => {
  const labels = new Map([['Q254156', 'Egyptian Museum of Berlin'], ['Q48183', 'German Wikipedia'], ['Q312353', 'Thutmose']]);

  it('prints the gold\'s properties with rank, qualifiers and references, and leaves the others out', () => {
    expect(statementLines('Q582172', BUST, labels)).toEqual([
      '## Q582172 | Bust of Queen Nefertiti | Nefertiti Bust',
      '   P195 collection: Egyptian Museum of Berlin (Q254156) [preferred] {P580 1924}',
      '      ref: imported from German Wikipedia (Q48183)',
      '   P170 creator: Thutmose (Q312353)',
      '      no reference',
    ]);
  });

  it('names every item a value, a qualifier or a reference points at, for their labels', () => {
    expect(namedIds(BUST).sort()).toEqual(['Q254156', 'Q312353', 'Q48183']);
  });

  it('says so of an item Wikidata does not hold', () => {
    expect(statementLines('Q1', undefined, labels)).toEqual(['## Q1 | (no English label) | no English Wikipedia article']);
  });
});
