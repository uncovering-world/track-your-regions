import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The article a World Heritage site or part stores where its item has no
 * English one (#1964), with the items and sitelinks the subset held on the
 * development database on 2026-12-21. Ephesus's own item (Q64699469) links one
 * article, in Turkish. Venice and its Lagoon's (Q11352141) links a Hungarian
 * and a Japanese one, and Venice (Q641), another carrier of 394 on 232 sites,
 * stands in for it in English. Tyre's (Q3991738), which Archaeology knows the
 * same place by, links a German and an Italian one. Fujisan's component
 * 1418-006, the Fuji Sengen-jinja Shrine (Q11526304), links a Japanese one
 * alone; 1418-002, Fujisan Hongu Sengen Taisha (Q653180), an English one. The
 * readers below are the test's own.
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

import { withPlaceArticles } from './articleChoice.js';
import { articleUrl } from './subset/values.js';
import { withOtherArticles } from './unescoArticles.js';
import { componentContents, factsForSite, indexWorldHeritageFacts } from './unescoWikidata.js';
import type { QueryRunner } from './wikidataQueries.js';

const entity = (qid: string) => ({ value: `http://www.wikidata.org/entity/${qid}` });
const carrier = (qid: string, whc: string, label: string, links: number, article?: string) => ({
  item: entity(qid), whc: { value: whc }, label: { value: label }, links: { value: String(links) },
  ...(article ? { article: { value: article } } : {}),
});

const VENICE = 'https://en.wikipedia.org/wiki/Venice';
const HONGU = 'https://en.wikipedia.org/wiki/Fujisan_Hong%C5%AB_Sengen_Taisha';
const TYRE_DE = articleUrl('Ruinen von Tyros', 'de');
const TYRE_IT = articleUrl('Tiro (città antica)', 'it');

const INDEX = indexWorldHeritageFacts([
  carrier('Q64699469', '1018', 'Ephesus', 2),
  carrier('Q11352141', '394', 'Venice and its Lagoon', 3),
  carrier('Q641', '394', 'Venice', 232, VENICE),
  carrier('Q3991738', '299', 'Tyre', 3),
  carrier('Q16482294', '1418', 'Fujisan, sacred place and source of artistic inspiration', 30,
    'https://en.wikipedia.org/wiki/Fujisan,_sacred_place_and_source_of_artistic_inspiration'),
  carrier('Q653180', '1418-002', 'Fujisan Hongū Sengen Taisha', 12, HONGU),
  carrier('Q11526304', '1418-006', 'Fuji Sengen-jinja Shrine', 2),
]);
const SITES = [
  { site: '1018', name: 'Ephesus' },
  { site: '394', name: 'Venice and its Lagoon' },
  { site: '299', name: 'Tyre' },
  { site: '1418', name: 'Fujisan, sacred place and source of artistic inspiration' },
];
const SUBSET = new Map<string, Record<string, string>>([
  ['Q64699469', { trwiki: 'Efes (Dünya Mirası)' }],
  ['Q11352141', { huwiki: 'Velence és lagúnája', jawiki: 'ヴェネツィアとその潟' }],
  ['Q3991738', { dewiki: 'Ruinen von Tyros', itwiki: 'Tiro (città antica)' }],
  ['Q11526304', { jawiki: '東口本宮冨士浅間神社' }],
]);

/** What the database holds: the articles places identified by an item hold, and those the World Heritage records' places hold. */
let identified: Array<{ item: string; article: string }>;
let sitesHold: Array<{ site: string; article: string }>;
let partsHold: Array<{ item: string; article: string }>;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  identified = [];
  sitesHold = [];
  partsHold = [];
  mocks.heldSubset.mockResolvedValue({ dumpDate: '2026-12-07' });
  mocks.fetchWikipediaArticles.mockImplementation(async (_door: unknown, qids: string[]) =>
    new Map(qids.flatMap((qid) => (SUBSET.has(qid) ? [[qid, SUBSET.get(qid)!] as const] : []))));
  mocks.readershipYear.mockResolvedValue({ months: ['2026-11-01'], editions: ['enwiki', 'jawiki', 'dewiki', 'itwiki'], fold: '' });
  mocks.editionViews.mockResolvedValue(new Map([['Q3991738', new Map([['dewiki', 900], ['itwiki', 400]])]]));
  mocks.query.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes('place_identifiers')) {
      return { rows: identified.filter((row) => (params[0] as string[]).includes(row.item)) };
    }
    if (sql.includes('unnest(rec.wikidata_items)')) {
      return { rows: partsHold.filter((row) => (params[0] as string[]).includes(row.item)) };
    }
    return { rows: sitesHold.filter((row) => (params[1] as string[]).includes(row.site)) };
  });
});

describe('withOtherArticles', () => {
  it('gives a site whose own item has no English article the one its item links, named as read off that item', async () => {
    const facts = factsForSite(await withOtherArticles(INDEX, SITES), '1018', 'Ephesus');
    expect(facts.article).toBe(articleUrl('Efes (Dünya Mirası)', 'tr'));
    expect(facts.articleItem).toBe('Q64699469');
  });

  it('dates an article read from the subset by its dump, and an English one by the run', async () => {
    const index = await withOtherArticles(INDEX, SITES);
    expect(factsForSite(index, '1018', 'Ephesus').articleReadAt).toBe('2026-12-07');
    expect(factsForSite(index, '394', 'Venice and its Lagoon').articleReadAt).toBeUndefined();
  });

  it('keeps Venice\'s English stand-in, and asks nothing about its own item\'s other languages', async () => {
    const facts = factsForSite(await withOtherArticles(INDEX, SITES), '394', 'Venice and its Lagoon');
    expect(facts.article).toBe(VENICE);
    expect(facts.articleItem).toBe('Q641');
    expect(mocks.fetchWikipediaArticles.mock.calls[0][1]).not.toContain('Q11352141');
  });

  it('keeps a site\'s and a part\'s English article and asks nothing about them', async () => {
    const index = await withOtherArticles(INDEX, SITES);
    expect(factsForSite(index, '1418', SITES[3].name).article)
      .toBe('https://en.wikipedia.org/wiki/Fujisan,_sacred_place_and_source_of_artistic_inspiration');
    expect(componentContents(index, '1418', [{ ref: '1418-002', item: 'Q653180' }])[0].article).toBe(HONGU);
    expect(mocks.fetchWikipediaArticles.mock.calls[0][1]).toEqual(['Q64699469', 'Q3991738', 'Q11526304']);
  });

  it('gives a part whose item has no English article the one its item links', async () => {
    const [shrine] = componentContents(await withOtherArticles(INDEX, SITES), '1418', [{ ref: '1418-006', item: 'Q11526304' }]);
    expect(shrine.article).toBe(articleUrl('東口本宮冨士浅間神社', 'ja'));
  });

  it('takes the article read most where the item links several, and keeps the one a serial site holds', async () => {
    expect(factsForSite(await withOtherArticles(INDEX, SITES), '299', 'Tyre').article).toBe(TYRE_DE);
    // A serial site's own item identifies no place: its holding is read through its record.
    sitesHold = [{ site: '299', article: TYRE_IT }];
    expect(factsForSite(await withOtherArticles(INDEX, SITES), '299', 'Tyre').article).toBe(TYRE_IT);
  });

  it('takes an item\'s only article before a readership year is built, and waits to choose among several', async () => {
    mocks.readershipYear.mockResolvedValue(null);
    const index = await withOtherArticles(INDEX, SITES);
    expect(factsForSite(index, '1018', 'Ephesus').article).toBe(articleUrl('Efes (Dünya Mirası)', 'tr'));
    expect(factsForSite(index, '299', 'Tyre').article).toBeNull();
  });

  it('keeps a held article in another language, unread, where no subset is held', async () => {
    mocks.heldSubset.mockResolvedValue(null);
    sitesHold = [{ site: '299', article: TYRE_IT }];
    const index = await withOtherArticles(INDEX, SITES);
    expect(factsForSite(index, '299', 'Tyre')).toMatchObject({ article: TYRE_IT, articleUnread: true });
    expect(factsForSite(index, '1018', 'Ephesus').article).toBeNull();
    expect(mocks.fetchWikipediaArticles).not.toHaveBeenCalled();
  });

  it('keeps the article a part holds through its record, where its item identifies no place and no subset is held', async () => {
    mocks.heldSubset.mockResolvedValue(null);
    const held = articleUrl('東口本宮冨士浅間神社', 'ja');
    partsHold = [{ item: 'Q11526304', article: held }];
    const [shrine] = componentContents(await withOtherArticles(INDEX, SITES), '1418', [{ ref: '1418-006', item: 'Q11526304' }]);
    expect(shrine.article).toBe(held);
  });

  it('gives a place both World Heritage and Archaeology know the article Archaeology\'s run gives it', async () => {
    // Tyre's item identifies its place, which both records belong to: one holding, one readership, one sitelink set.
    const run: QueryRunner = { sparql: vi.fn(), phase: vi.fn(), step: vi.fn(async () => {}) };
    for (const held of [null, TYRE_IT]) {
      identified = held ? [{ item: 'Q3991738', article: held }] : [];
      sitesHold = held ? [{ site: '299', article: held }] : [];
      const archaeology = { qid: 'Q3991738', articleUrl: null as string | null };
      await withPlaceArticles(run, [archaeology], (place) => place.qid);
      const heritage = factsForSite(await withOtherArticles(INDEX, SITES), '299', 'Tyre');
      expect(heritage.article).toBe(archaeology.articleUrl);
      expect(heritage.article).toBe(held ?? TYRE_DE);
    }
  });
});
