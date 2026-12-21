import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The article a place or a work stores (#1964, #2717, #2736), chosen from its
 * item's sitelinks as the subset holds them on the development database, with
 * the readers of the year to 2026-11: the Mona Lisa has an English article;
 * Bruegel's Head of an Old Peasant Woman in the Alte Pinakothek (Q3985190) has
 * eight editions and no English one, read most in Italian (1,828 views over
 * the year) and 624 times in German. Bolzano's Waltherplatz (Q17505282) has
 * no English article and is read 5,224 times in German against 452 in Italian:
 * Italy's language would pick the Italian one, its readers the German one.
 * The Korkyt Ata Memorial in Kazakhstan (Q12575884) is read most in Kazakh.
 * Venice and its Lagoon (Q11352141), the site's own item, links a Hungarian
 * and a Japanese article, and its source stands the English Venice in.
 */

const mocks = vi.hoisted(() => ({
  fetchWikipediaArticles: vi.fn(),
  readershipYear: vi.fn(),
  editionViews: vi.fn(),
  heldSubset: vi.fn(),
  query: vi.fn(),
}));
vi.mock('./wikidataQueries.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./wikidataQueries.js')>(),
  fetchWikipediaArticles: mocks.fetchWikipediaArticles,
}));
vi.mock('../dumps/readership/workReadership.js', () => ({
  readershipYear: mocks.readershipYear,
  editionViews: mocks.editionViews,
}));
vi.mock('../dumps/wikidata/subsetTables.js', () => ({ heldSubset: mocks.heldSubset }));
vi.mock('../../db/index.js', () => ({ pool: { query: mocks.query } }));

import { chosenArticle, chosenEdition, otherLanguageArticles, withPlaceArticles } from './articleChoice.js';
import { readsSubset } from './subset/reader.js';
import type { QueryRunner } from './wikidataQueries.js';

const MONA_LISA: Record<string, string> = { enwiki: 'Mona Lisa', dewiki: 'Mona Lisa', frwiki: 'La Joconde' };
const HEAD_OF_PEASANT: Record<string, string> = {
  dewiki: 'Kopf einer alten Bäuerin', eswiki: 'Cabeza de anciana campesina', frwiki: 'Tête de paysanne',
  itwiki: 'Testa di vecchia contadina', jawiki: '農婦の頭部', nlwiki: 'Hoofd van een boerin',
  plwiki: 'Głowa starej wieśniaczki', ruwiki: 'Портрет старухи (картина Брейгеля)',
};
const HEAD_OF_PEASANT_VIEWS = new Map([
  ['itwiki', 1828], ['ruwiki', 1328], ['plwiki', 810], ['nlwiki', 722], ['frwiki', 672], ['dewiki', 624],
  ['jawiki', 582], ['eswiki', 303],
]);
const WALTHERPLATZ: Record<string, string> = { dewiki: 'Waltherplatz', itwiki: 'Piazza Walther', lldwiki: 'Plaza Walther' };
const WALTHERPLATZ_VIEWS = new Map([['dewiki', 5224], ['itwiki', 452], ['lldwiki', 30]]);
const KORKYT_ATA: Record<string, string> = {
  kkwiki: 'Қорқыт Ата ескерткіші', ruwiki: 'Мемориальный комплекс «Коркыт ата»', plwiki: 'Mauzoleum Korkyt Aty',
  uzwiki: 'Qorqit ota yodgorligi',
};
const KORKYT_ATA_VIEWS = new Map([['kkwiki', 1912], ['ruwiki', 1132], ['plwiki', 98]]);
const VENICE_AND_ITS_LAGOON: Record<string, string> = { huwiki: 'Velence és lagúnája', jawiki: 'ヴェネツィアとその潟' };
/** The year's counted editions, most read first, as `countedEditions` orders them. */
const EDITIONS = ['enwiki', 'jawiki', 'dewiki', 'eswiki', 'ruwiki', 'frwiki', 'itwiki', 'plwiki', 'nlwiki'];

describe('chosenEdition', () => {
  it('keeps the English article where there is one, whatever is read most', () => {
    expect(chosenEdition(MONA_LISA, { views: new Map([['frwiki', 1e7]]), editions: EDITIONS })).toBe('enwiki');
  });

  it('links a work written up only in German to its German article', () => {
    expect(chosenEdition({ dewiki: 'Kopf einer alten Bäuerin' }, { views: new Map(), editions: EDITIONS })).toBe('dewiki');
  });

  it('takes the article read most among several editions and no English one, not the museum country\'s', () => {
    // The Alte Pinakothek is in Germany; the Italian article is read three times as often (#2736).
    expect(chosenEdition(HEAD_OF_PEASANT, { views: HEAD_OF_PEASANT_VIEWS, editions: EDITIONS })).toBe('itwiki');
  });

  it('takes the edition with the most readers where no article of the work was read', () => {
    expect(chosenEdition(HEAD_OF_PEASANT, { views: new Map(), editions: EDITIONS })).toBe('jawiki');
  });

  it('falls back to the site where no readership year is built', () => {
    expect(chosenEdition(HEAD_OF_PEASANT, { views: new Map(), editions: [] })).toBe('dewiki');
  });

  it('chooses nothing for a work with no article', () => {
    expect(chosenEdition({}, { views: new Map(), editions: EDITIONS })).toBeNull();
  });
});

describe('chosenArticle', () => {
  const read = { views: WALTHERPLATZ_VIEWS, editions: EDITIONS };

  it('stores the English article where the item has one, over a held article, a stand-in and every reader', () => {
    expect(chosenArticle(MONA_LISA, {
      views: new Map([['frwiki', 1e7]]), editions: EDITIONS,
      held: 'https://fr.wikipedia.org/wiki/La_Joconde', standIn: 'https://en.wikipedia.org/wiki/Leonardo_da_Vinci',
    })).toBe('https://en.wikipedia.org/wiki/Mona_Lisa');
  });

  it('takes the article read most where the item has no English one, not the country\'s language', () => {
    // Bolzano is in Italy; its square is read ten times as often in German.
    expect(chosenArticle(WALTHERPLATZ, read)).toBe('https://de.wikipedia.org/wiki/Waltherplatz');
    expect(chosenArticle(KORKYT_ATA, { views: KORKYT_ATA_VIEWS, editions: EDITIONS }))
      .toBe('https://kk.wikipedia.org/wiki/%D2%9A%D0%BE%D1%80%D2%9B%D1%8B%D1%82_%D0%90%D1%82%D0%B0_%D0%B5%D1%81%D0%BA%D0%B5%D1%80%D1%82%D0%BA%D1%96%D1%88%D1%96');
  });

  it('breaks a tie of readers by the edition read most that year, then by site, whatever order the item lists them in', () => {
    const tied = new Map([['itwiki', 400], ['dewiki', 400]]);
    const reversed = { lldwiki: 'Plaza Walther', itwiki: 'Piazza Walther', dewiki: 'Waltherplatz' };
    expect(chosenArticle(WALTHERPLATZ, { views: tied, editions: EDITIONS })).toBe('https://de.wikipedia.org/wiki/Waltherplatz');
    expect(chosenArticle(reversed, { views: tied, editions: EDITIONS })).toBe('https://de.wikipedia.org/wiki/Waltherplatz');
    // Neither edition counted that year: the site decides.
    expect(chosenArticle(reversed, { views: new Map(), editions: [] })).toBe('https://de.wikipedia.org/wiki/Waltherplatz');
  });

  it('keeps a held article in another language while the item still links one in its edition', () => {
    expect(chosenArticle(WALTHERPLATZ, { ...read, held: 'https://it.wikipedia.org/wiki/Piazza_Walther' }))
      .toBe('https://it.wikipedia.org/wiki/Piazza_Walther');
    // Renamed on its edition: the item's title today is kept, in the held edition.
    expect(chosenArticle(WALTHERPLATZ, { ...read, held: 'https://it.wikipedia.org/wiki/Piazza_Walther_(Bolzano)' }))
      .toBe('https://it.wikipedia.org/wiki/Piazza_Walther');
  });

  it('chooses again once the item no longer links the held article\'s edition', () => {
    const withoutItalian = { dewiki: 'Waltherplatz', lldwiki: 'Plaza Walther' };
    expect(chosenArticle(withoutItalian, { ...read, held: 'https://it.wikipedia.org/wiki/Piazza_Walther' }))
      .toBe('https://de.wikipedia.org/wiki/Waltherplatz');
    // An English article the item no longer links is not kept either.
    expect(chosenArticle(WALTHERPLATZ, { ...read, held: 'https://en.wikipedia.org/wiki/Waltherplatz' }))
      .toBe('https://de.wikipedia.org/wiki/Waltherplatz');
  });

  it('replaces a held article in another language once the item gains an English one', () => {
    expect(chosenArticle({ ...WALTHERPLATZ, enwiki: 'Waltherplatz' }, { ...read, held: 'https://it.wikipedia.org/wiki/Piazza_Walther' }))
      .toBe('https://en.wikipedia.org/wiki/Waltherplatz');
  });

  it('keeps an English stand-in ahead of the item\'s own articles in other languages', () => {
    const venice = 'https://en.wikipedia.org/wiki/Venice';
    expect(chosenArticle(VENICE_AND_ITS_LAGOON, { views: new Map([['huwiki', 900]]), editions: EDITIONS, standIn: venice }))
      .toBe(venice);
    expect(chosenArticle(VENICE_AND_ITS_LAGOON, { views: new Map([['huwiki', 900]]), editions: EDITIONS }))
      .toBe('https://hu.wikipedia.org/wiki/Velence_%C3%A9s_lag%C3%BAn%C3%A1ja');
  });

  it('takes an item\'s only article before a readership year is built, but no pick among several', () => {
    // Ephesus's site item links one article, in Turkish: there is nothing for readers to decide.
    expect(chosenArticle({ trwiki: 'Efes (Dünya Mirası)' }, {
      views: new Map(), editions: [], waitForReaders: true,
    })).toBe('https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)');
    expect(chosenArticle(WALTHERPLATZ, { views: new Map(), editions: [], waitForReaders: true })).toBeNull();
  });

  it('stores nothing for an item with no article and nothing standing in', () => {
    expect(chosenArticle({}, { ...read, held: 'https://de.wikipedia.org/wiki/Waltherplatz' })).toBeNull();
  });
});

describe('withPlaceArticles', () => {
  const run: QueryRunner = { sparql: vi.fn(), phase: vi.fn(), step: vi.fn(async () => {}) };
  const place = (qid: string, articleUrl: string | null) => ({ qid, articleUrl });

  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map([['Q17505282', WALTHERPLATZ], ['Q12575884', KORKYT_ATA]]));
    mocks.readershipYear.mockResolvedValue({ months: ['2026-11-01'], editions: EDITIONS, fold: '' });
    mocks.editionViews.mockResolvedValue(new Map([['Q17505282', WALTHERPLATZ_VIEWS], ['Q12575884', KORKYT_ATA_VIEWS]]));
    mocks.query.mockResolvedValue({ rows: [] });
  });

  it('gives a place with no English article the one read most, keeps an English one and leaves one with no article none', async () => {
    const square = place('Q17505282', null);
    const memorial = place('Q12575884', null);
    const unwritten = place('Q999999901', null);
    const english = place('Q12418', 'https://en.wikipedia.org/wiki/Mona_Lisa');
    await withPlaceArticles(run, [square, memorial, unwritten, english], (p) => p.qid);
    expect(square.articleUrl).toBe('https://de.wikipedia.org/wiki/Waltherplatz');
    expect(memorial.articleUrl).toMatch(/^https:\/\/kk\.wikipedia\.org\/wiki\//);
    expect(unwritten.articleUrl).toBeNull();
    expect(english.articleUrl).toBe('https://en.wikipedia.org/wiki/Mona_Lisa');
    // Only the places with no English article are read, and only those with articles ask their readers and their holdings.
    expect(mocks.fetchWikipediaArticles).toHaveBeenCalledWith(run.sparql, ['Q17505282', 'Q12575884', 'Q999999901'], run.step);
    expect(mocks.editionViews).toHaveBeenCalledWith(expect.anything(), ['Q17505282', 'Q12575884']);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('place_identifiers'), [['Q17505282', 'Q12575884']]);
  });

  it('keeps the article the place holds while its item still links that edition', async () => {
    mocks.query.mockResolvedValue({ rows: [{ item: 'Q17505282', article: 'https://it.wikipedia.org/wiki/Piazza_Walther' }] });
    const square = place('Q17505282', null);
    await withPlaceArticles(run, [square], (p) => p.qid);
    expect(square.articleUrl).toBe('https://it.wikipedia.org/wiki/Piazza_Walther');
  });

  it('takes no new article in another language before a readership year is built, and keeps a held one', async () => {
    mocks.readershipYear.mockResolvedValue(null);
    mocks.query.mockResolvedValue({ rows: [{ item: 'Q17505282', article: 'https://it.wikipedia.org/wiki/Piazza_Walther' }] });
    const square = place('Q17505282', null);
    const memorial = place('Q12575884', null);
    await withPlaceArticles(run, [square, memorial], (p) => p.qid);
    expect(square.articleUrl).toBe('https://it.wikipedia.org/wiki/Piazza_Walther');
    expect(memorial.articleUrl).toBeNull();
  });

  it('asks nothing where every place has an English article', async () => {
    await withPlaceArticles(run, [place('Q12418', 'https://en.wikipedia.org/wiki/Mona_Lisa')], (p) => p.qid);
    expect(mocks.fetchWikipediaArticles).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('asks no readers and no holdings where no place without an English article has another', async () => {
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map());
    const unwritten = place('Q999999901', null);
    await withPlaceArticles(run, [unwritten], (p) => p.qid);
    expect(unwritten.articleUrl).toBeNull();
    expect(mocks.readershipYear).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });
});

describe('otherLanguageArticles', () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.heldSubset.mockResolvedValue({ dumpDate: '2026-12-07' });
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map([['Q17505282', WALTHERPLATZ], ['Q12575884', KORKYT_ATA]]));
    mocks.readershipYear.mockResolvedValue({ months: ['2026-11-01'], editions: EDITIONS, fold: '' });
    mocks.editionViews.mockResolvedValue(new Map([['Q17505282', WALTHERPLATZ_VIEWS], ['Q12575884', KORKYT_ATA_VIEWS]]));
    mocks.query.mockResolvedValue({ rows: [] });
  });

  it('chooses out of the articles the local subset holds, as a place of a Wikidata kind is chosen', async () => {
    const chosen = await otherLanguageArticles(['Q17505282', 'Q12575884']);
    expect(chosen.get('Q17505282')).toBe('https://de.wikipedia.org/wiki/Waltherplatz');
    expect(chosen.get('Q12575884')).toMatch(/^https:\/\/kk\.wikipedia\.org\/wiki\//);
    // Read from the subset, never from the live service.
    expect(readsSubset(mocks.fetchWikipediaArticles.mock.calls[0][0])).toBe(true);
  });

  it('keeps the held article in another language, unread, and takes no new one where no subset is held', async () => {
    mocks.heldSubset.mockResolvedValue(null);
    mocks.query.mockResolvedValue({
      rows: [
        { item: 'Q17505282', article: 'https://it.wikipedia.org/wiki/Piazza_Walther' },
        // An English article the run's own reading did not find is not kept on trust.
        { item: 'Q12575884', article: 'https://en.wikipedia.org/wiki/Korkyt_Ata' },
      ],
    });
    const chosen = await otherLanguageArticles(['Q17505282', 'Q12575884']);
    expect([...chosen]).toEqual([['Q17505282', 'https://it.wikipedia.org/wiki/Piazza_Walther'], ['Q12575884', null]]);
    expect(mocks.fetchWikipediaArticles).not.toHaveBeenCalled();
  });

  it('asks nothing for no item', async () => {
    expect((await otherLanguageArticles([])).size).toBe(0);
    expect(mocks.heldSubset).not.toHaveBeenCalled();
  });
});
