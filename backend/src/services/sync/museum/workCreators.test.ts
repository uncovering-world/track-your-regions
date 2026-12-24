import { describe, expect, it } from 'vitest';
import { creatorsOfStatements, type CreatorStatement } from './workCreators.js';

// The two brothers of the Ghent Altarpiece (Q734834), as Wikidata names them: Hubert "presumably".
const JAN: CreatorStatement = { item: 'Q102272', label: 'Jan van Eyck', nature: [] };
const HUBERT: CreatorStatement = { item: 'Q364350', label: 'Hubert van Eyck', nature: ['Q18122778'] };

describe('creatorsOfStatements (ADR-0320)', () => {
  it('marks the maker in doubt, and nobody where no statement says so', () => {
    expect(creatorsOfStatements([JAN, HUBERT])).toEqual({
      creators: ['Jan van Eyck', 'Hubert van Eyck'], attributedCreators: ['Hubert van Eyck'],
    });
    expect(creatorsOfStatements([JAN])).toEqual({ creators: ['Jan van Eyck'] });
  });

  it('leaves out a maker whose attribution was taken back', () => {
    expect(creatorsOfStatements([JAN, { ...HUBERT, nature: ['Q230768', 'Q70918737'] }])).toEqual({ creators: ['Jan van Eyck'] });
  });

  it('holds a maker named twice certain where one statement is, whichever was read first', () => {
    const sure = { ...HUBERT, nature: [] };
    const namesake = { ...sure, item: 'Q1290173', label: 'Hubert  van eyck' };
    for (const statements of [[HUBERT, sure], [sure, HUBERT], [HUBERT, namesake]]) {
      expect(creatorsOfStatements(statements)).toEqual({ creators: ['Hubert van Eyck'] });
    }
  });
});
