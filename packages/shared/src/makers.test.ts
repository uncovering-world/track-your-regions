import { describe, expect, it } from 'vitest';
import { isMakerArticle, makersOf } from './makers.js';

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
