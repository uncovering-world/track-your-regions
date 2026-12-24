import { describe, expect, it } from 'vitest';
import { ALL_ARTICLES_BYTES, FIRST_ARTICLE_BYTES, passagesOf, plainWikitext, tellingWords, type ArticleText } from './passages.js';

/** What of a site's articles goes to Jev (#3562, ADR-0322). */

const article = (wikitext: string, title = 'Works of Antoni Gaudí'): ArticleText => ({ wiki: 'en', title, revid: 1, wikitext });
const NAMES = ['Park Güell', 'Casa Vicens', 'Casa Batlló'];
const sent = (wikitext: string) => passagesOf({ own: [article(wikitext)], parts: [] }, NAMES, [1984, 2005])[0]?.text;

describe('wikitext as it reads', () => {
  it('drops a comment whatever it holds, and one never closed with all after it', () => {
    expect(plainWikitext('a<!-- one <!-- two -->b<!---->c<!-- > -- > never closed <!-- d')).toBe('abc');
  });

  it('keeps the words of a link and drops notes, comments and pictures', () => {
    expect(plainWikitext(
      "'''[[Casa Vicens]]''' [[File:Casa Vicens.jpg|thumb|The [[house]] in 2005]]was<!-- check --> added<ref name=\"a\">UNESCO 1990</ref> in [[2005|that year]].<ref name=\"a\"/>",
    ).trim()).toBe('Casa Vicens was added in that year.');
  });

  it('is read in a moment though the article is written to hold it up', () => {
    const begun = Date.now();
    for (const opening of ['<!--', '<ref>', '<ref ', '[[', '[[File:x.jpg|', '[https://a']) plainWikitext(opening.repeat(100_000));
    expect(Date.now() - begun).toBeLessThan(2000);
  });
});

describe('the words that tell the parts apart', () => {
  it('leave out one most of the parts share', () => {
    const churches = ['Church of Achao', 'Church of Castro', 'Church of Tenaún', 'Church of Nercón'];
    expect([...tellingWords(churches)]).toEqual(['achao', 'castro', 'tenaún', 'nercón']);
  });
});

describe('the passages', () => {
  it('are the opening and what names a year, a part or the List, in the article\'s order', () => {
    const text = sent([
      'The Works of Antoni Gaudí is a site.', 'Its architect was born in Reus.', 'He liked trams.',
      'In 1984 Park Güell was inscribed.', 'Casa Batlló and Casa Vicens were added in 2005.',
    ].join('\n\n'));
    expect(text).toBe([
      'The Works of Antoni Gaudí is a site.', 'Its architect was born in Reus.',
      'In 1984 Park Güell was inscribed.', 'Casa Batlló and Casa Vicens were added in 2005.',
    ].join('\n'));
  });

  it('send a table\'s row under its header, which says what the year is', () => {
    const text = sent('Opening.\n\nSecond.\n\n{| class="wikitable"\n! Name !! Joined\n|-\n| Casa Vicens || 2005\n|-\n| Parking || none\n|}');
    expect(text).toContain('! Name !! Joined');
    expect(text).toContain('| Casa Vicens || 2005');
    expect(text).not.toContain('Parking');
  });

  it.each(['scope="row"', "scope='row'", 'scope = row'])('send a row headed by its own cell, %s, under the table\'s header too', (scope) => {
    const text = sent(`Opening.\n\nSecond.\n\n{| class="wikitable"\n! Name !! Built !! Joined\n|-\n! ${scope} | Casa Vicens\n| 1883 || 2005\n|}`);
    expect(text).toContain('! Name !! Built !! Joined');
    expect(text).toContain('| 1883 || 2005');
  });

  it('stay within the length of an article and of all of them, the most telling kept', () => {
    const filler = Array.from({ length: 400 }, (_one, at) => `UNESCO met in 2005, point ${at}: ${'ж'.repeat(60)}`).join('\n\n');
    const long = `${filler}\n\nCasa Vicens joined the World Heritage List in 2005.`;
    const passages = passagesOf({ own: Array.from({ length: 7 }, (_one, at) => article(long, `Article ${at}`)), parts: [] }, NAMES, [1984, 2005]);
    const size = (text: string) => Buffer.byteLength(text, 'utf8');
    expect(size(passages[0].text)).toBeLessThanOrEqual(FIRST_ARTICLE_BYTES);
    expect(passages.reduce((total, { text }) => total + size(text), 0)).toBeLessThanOrEqual(ALL_ARTICLES_BYTES);
    expect(passages[0].text).toContain('Casa Vicens joined');
  });

  it('send of a part\'s own article only what tells, and nothing of one that says nothing', () => {
    const own = [article('Andrefana Dry Forests is a site.')];
    const parts = [article('Ankarana is a reserve.\n\nAnkarana joined the World Heritage site in 2023.', 'Ankarana'), article('Mikea is a park.', 'Mikea')];
    expect(passagesOf({ own, parts }, ['Ankarana', 'Mikea'], [1990, 2023])).toEqual([
      { article: 'Works of Antoni Gaudí', language: 'en', text: 'Andrefana Dry Forests is a site.' },
      { article: 'Ankarana', language: 'en', text: 'Ankarana joined the World Heritage site in 2023.' },
    ]);
  });
});
