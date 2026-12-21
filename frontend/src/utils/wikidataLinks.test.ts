/**
 * Where a Wikidata id and a stored article can take a curator.
 *
 * The item's page is built here and nowhere else, only from an id that *is* a
 * QID: a template literal over `external_id` would send a UNESCO row's `738` to
 * `wikidata.org/wiki/738`, which is not a page. A stored article is named by its
 * title and, where it is not English, by its language in that language's own
 * name (#1964).
 */

import { describe, it, expect } from 'vitest';
import { wikidataItemUrl, wikipediaArticleTitle, wikipediaTitleWords, wikipediaWords } from './wikidataLinks';

describe('wikidataItemUrl', () => {
  it('opens the item for a QID', () => {
    expect(wikidataItemUrl('Q1662392')).toBe('https://www.wikidata.org/wiki/Q1662392');
  });

  it('answers nothing for an id that is not a QID', () => {
    // A World Heritage id, a curator-created row's id, an empty value: none of them
    // is a Wikidata page, and a link to `wikidata.org/wiki/738` would be a dead end.
    for (const id of ['738', 'manual-12', 'q12', 'Q12a', '', ' Q12', undefined, null]) {
      expect(wikidataItemUrl(id), String(id)).toBeNull();
    }
  });
});

describe('wikipediaWords', () => {
  // Ephesus, the World Heritage site: its item links one article, in Turkish (#1964).
  const EFES = 'https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)';

  it("names a stored article's language where it is not English", () => {
    expect(wikipediaWords(null, EFES)).toBe('Wikipedia (Türkçe)');
    // Simple English is English.
    expect(wikipediaWords(null, 'https://simple.wikipedia.org/wiki/Ephesus')).toBe('Wikipedia');
  });

  it("names the reader's edition ahead of the stored article's", () => {
    expect(wikipediaWords({ language: 'de' }, EFES)).toBe('Wikipedia (Deutsch)');
  });
});

describe('wikipediaTitleWords', () => {
  it('names an article by its title, and by its language where it is not English', () => {
    expect(wikipediaTitleWords('https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)')).toBe('Efes (Dünya Mirası) · Türkçe');
    expect(wikipediaTitleWords('https://en.wikipedia.org/wiki/Riesi_(Seengen)')).toBe('Riesi (Seengen)');
  });

  it('gives back an address that names no article as it is', () => {
    expect(wikipediaTitleWords('https://en.wikipedia.org/w/index.php?curid=1')).toBe('https://en.wikipedia.org/w/index.php?curid=1');
  });
});

describe('wikipediaArticleTitle', () => {
  it('reads the title a reader names the article by (#1975)', () => {
    expect(wikipediaArticleTitle('https://en.wikipedia.org/wiki/Statue_of_Liberty')).toBe('Statue of Liberty');
    expect(wikipediaArticleTitle('https://en.wikipedia.org/wiki/Cavernas_do_Perua%C3%A7u_Environmental_Protection_Area'))
      .toBe('Cavernas do Peruaçu Environmental Protection Area');
  });

  it('gives back an address that names no article as it is', () => {
    expect(wikipediaArticleTitle('https://en.wikipedia.org/w/index.php?curid=1')).toBe('https://en.wikipedia.org/w/index.php?curid=1');
    expect(wikipediaArticleTitle('not a url')).toBe('not a url');
    // A bare '%' is no escape, so the address is shown as it stands.
    expect(wikipediaArticleTitle('https://en.wikipedia.org/wiki/100%_Wool')).toBe('https://en.wikipedia.org/wiki/100%_Wool');
  });
});
