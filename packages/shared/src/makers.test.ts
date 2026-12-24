import { describe, expect, it } from 'vitest';
import { isMakerArticle, makersOf, makerStanding } from './makers.js';

// Saint Peter's Square's architect, as the dev catalogue's subset holds him (Q160538).
const BERNINI = { item: 'Q160538', label: 'Gian Lorenzo Bernini', role: 'architect' };
const ARTICLE = 'https://en.wikipedia.org/wiki/Gian_Lorenzo_Bernini';

describe('makersOf and a maker\'s article (#2712)', () => {
  it('keeps the English article of a maker read with an item', () => {
    expect(makersOf([{ ...BERNINI, article: ARTICLE }])).toEqual([{ ...BERNINI, article: ARTICLE }]);
  });

  it('drops an article on a name with no item, or an address that is no English article', () => {
    expect(makersOf([{ label: 'Gian Lorenzo Bernini', role: 'architect', article: ARTICLE }]))
      .toEqual([{ label: 'Gian Lorenzo Bernini', role: 'architect' }]);
    for (const article of ['https://it.wikipedia.org/wiki/Gian_Lorenzo_Bernini', 'javascript:alert(1)', null, 7]) {
      expect(makersOf([{ ...BERNINI, article }])).toEqual([BERNINI]);
    }
  });

  it('holds an article to the column\'s width', () => {
    expect(isMakerArticle(ARTICLE)).toBe(true);
    expect(isMakerArticle(`${ARTICLE}${'x'.repeat(1000)}`)).toBe(false);
  });
});

describe('makerStanding (ADR-0320)', () => {
  it('reads an attribution, and its neighbours, as a maker in doubt', () => {
    // The Colossus (Q2413468) names Goya with P5102 attribution.
    for (const value of ['Q230768', 'Q18122778', 'Q30230067', 'Q56644435', 'Q18912752', 'Q32188232', 'Q59783740']) {
      expect(makerStanding([value])).toBe('attributed');
    }
  });

  it('names nobody where the attribution is taken back, a doubt beside it or not', () => {
    for (const value of ['Q70918737', 'Q105675146', 'Q59237924', 'Q16886573']) {
      expect(makerStanding([value])).toBe('none');
      expect(makerStanding(['Q230768', value])).toBe('none');
    }
  });

  it('leaves a maker certain with no qualifier, or one that says nothing of who they are', () => {
    expect(makerStanding([])).toBe('certain');
    // circa, mainly, forgery
    for (const value of ['Q5727902', 'Q91013007', 'Q1332286']) expect(makerStanding([value])).toBe('certain');
  });
});

describe('makersOf and a maker held by attribution', () => {
  const SOAMI = { item: 'Q2746002', label: 'Sōami', role: 'creator' };

  it('keeps the mark, and reads a list of before as certain', () => {
    expect(makersOf([{ ...SOAMI, attributed: true }, BERNINI])).toEqual([{ ...SOAMI, attributed: true }, BERNINI]);
    expect(makersOf([{ ...SOAMI, attributed: false }, { ...SOAMI, attributed: 'yes' }])).toEqual([SOAMI, SOAMI]);
  });
});
