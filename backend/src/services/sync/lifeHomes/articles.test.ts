import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../../db/index.js';
import { RobotsRefusal } from '../../robots/robotsSignals.js';
import { WaitBudget } from '../wikidataUtils.js';
import { ArticleReader } from './articles.js';
import { articleOf, type ArticleStore, type HomeArticle, type HomeEdition, type LinkedPerson } from './articleStore.js';
import { peopleAmong } from './statements.js';
import { readFurther, readItems, readLinks, readOpenings, readRevisions } from './wikipedia.js';

vi.mock('./wikipedia.js', async importOriginal => ({
  ...await importOriginal<typeof import('./wikipedia.js')>(),
  readOpenings: vi.fn(), readRevisions: vi.fn(), readLinks: vi.fn(), readFurther: vi.fn(), readItems: vi.fn(),
}));
vi.mock('./statements.js', () => ({ peopleAmong: vi.fn() }));
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));

const LONG_AGO = new Date('2026-01-01T00:00:00Z');
const kept = (item: string, more: Partial<HomeArticle> = {}): HomeArticle => ({
  item, wiki: 'dewiki', title: `Haus ${item}`, revision: 1, opening: 'Ein Haus.', further: 'Mehr.', links: ['Goethe'], checkedAt: LONG_AGO, ...more,
});

/** A store over a map, which is what it kept. */
function storeOf(...articles: HomeArticle[]): ArticleStore & { held: Map<string, HomeArticle>; people: Map<string, LinkedPerson> } {
  const held = new Map(articles.map(article => [article.item, article]));
  const people = new Map<string, LinkedPerson>();
  return {
    held, people,
    articles: async items => new Map(items.flatMap(item => (held.has(item) ? [[item, held.get(item)!] as const] : []))),
    keep: async (article) => { held.set(article.item, { ...article, checkedAt: new Date() }); },
    unchanged: vi.fn(async () => undefined),
    links: async (_wiki, titles) => new Map(titles.flatMap(title => (people.has(title) ? [[title, people.get(title)!] as const] : []))),
    keepLinks: async (_wiki, links) => { for (const [title, person] of links) people.set(title, person); },
  };
}

const editions = (...items: string[]): Map<string, HomeEdition> => new Map(items.map(item => [item, { wiki: 'dewiki', title: `Haus ${item}` }]));
let cancelled = false;
const readerOf = (store: ArticleStore, budget = new WaitBudget(1000)) => new ArticleReader({
  store, wikidata: { sparql: vi.fn(), phase: () => undefined, step: async () => undefined },
  door: { userAgent: 'test/1.0', budget, isCancelled: () => cancelled }, onPhase: () => undefined,
});

beforeEach(() => {
  cancelled = false;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.mocked(readOpenings).mockImplementation(async (_door, _wiki, titles) => new Map(titles.map(title => [title, { revision: 7, opening: `Neu: ${title}` }])));
  vi.mocked(readRevisions).mockImplementation(async (_door, _wiki, titles) => new Map(titles.map(title => [title, 1])));
});
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('which of its articles a place is read by', () => {
  it('is the English one, else the first of the editions, and none in any other', () => {
    expect(articleOf({ dewiki: 'Haus', enwiki: 'House' })).toEqual({ wiki: 'enwiki', title: 'House' });
    expect(articleOf({ ukwiki: 'Будинок', ruwiki: 'Дом' })).toEqual({ wiki: 'ruwiki', title: 'Дом' });
    expect(articleOf({ bewiki: 'Дом', ukwiki: 'Будинок' })).toEqual({ wiki: 'ukwiki', title: 'Будинок' });
    expect(articleOf({ bewiki: 'Дом' })).toBeNull();
    expect(articleOf({})).toBeNull();
  });
});

describe('the articles of a run (ADR-0293 decision 4)', () => {
  it('reads what was never read, twenty an ask, and keeps it as it comes', async () => {
    const store = storeOf();
    const items = Array.from({ length: 25 }, (_, i) => `Q${i + 1}`);
    await readerOf(store).articles(editions(...items));
    expect(vi.mocked(readOpenings).mock.calls.map(([, , titles]) => titles.length)).toEqual([20, 5]);
    expect(store.held.get('Q25')).toMatchObject({ revision: 7, opening: 'Neu: Haus Q25', further: null, links: null });
  });

  it('reads again only what was edited since, and asks nothing of what it read today', async () => {
    const store = storeOf(kept('Q1'), kept('Q2'), kept('Q3', { checkedAt: new Date() }));
    vi.mocked(readRevisions).mockResolvedValue(new Map([['Haus Q1', 1], ['Haus Q2', 2]]));
    const articles = await readerOf(store).articles(editions('Q1', 'Q2', 'Q3'));
    expect(vi.mocked(readRevisions).mock.calls.map(([, , titles]) => titles)).toEqual([['Haus Q1', 'Haus Q2']]);
    expect(vi.mocked(readOpenings).mock.calls.map(([, , titles]) => titles)).toEqual([['Haus Q2']]);
    expect(store.unchanged).toHaveBeenCalledWith(['Q1']);
    expect(articles.get('Q1')?.further).toBe('Mehr.');
    expect(articles.get('Q2')).toMatchObject({ revision: 7, further: null, links: null });
  });

  it('reads a place again whose article is another one now', async () => {
    const store = storeOf(kept('Q1', { wiki: 'enwiki', checkedAt: new Date() }));
    expect((await readerOf(store).articles(editions('Q1'))).get('Q1')?.wiki).toBe('dewiki');
  });

  it('goes on without an edition that refuses, and stops asking after five failures', async () => {
    vi.mocked(readOpenings).mockImplementation(async (_door, wiki, titles) => {
      if (wiki === 'xxwiki') throw new RobotsRefusal('xx.wikipedia.org', 'no model input');
      return new Map(titles.map(title => [title, { revision: 7, opening: 'x' }]));
    });
    const mixed = new Map<string, HomeEdition>([
      ...Array.from({ length: 41 }, (_, i): [string, HomeEdition] => [`Q${i + 100}`, { wiki: 'xxwiki', title: `X${i}` }]), ['Q1', { wiki: 'dewiki', title: 'Haus' }],
    ]);
    const reader = readerOf(storeOf());
    expect([...(await reader.articles(mixed)).keys()]).toEqual(['Q1']);
    expect(reader.failed).toBe(true);
    expect(readOpenings).toHaveBeenCalledTimes(2);

    vi.mocked(readOpenings).mockReset().mockRejectedValue(new Error('503'));
    await readerOf(storeOf()).articles(editions(...Array.from({ length: 200 }, (_, i) => `Q${i + 1}`)));
    expect(readOpenings).toHaveBeenCalledTimes(5);
  });

  it('takes the article it kept where the edited one could not be read', async () => {
    vi.mocked(readRevisions).mockResolvedValue(new Map([['Haus Q1', 2]]));
    vi.mocked(readOpenings).mockRejectedValue(new Error('503'));
    expect((await readerOf(storeOf(kept('Q1'))).articles(editions('Q1'))).get('Q1')?.revision).toBe(1);
  });

  it('asks nothing once its patience is spent, and throws where the run is cancelled', async () => {
    const spent = readerOf(storeOf(), new WaitBudget(0));
    expect((await spent.articles(editions('Q1'))).size).toBe(0);
    expect(spent.failed).toBe(true);
    cancelled = true;
    await expect(readerOf(storeOf()).articles(editions('Q1'))).rejects.toThrow('Sync cancelled');
    expect(readOpenings).not.toHaveBeenCalled();
  });

  it('reads links and the whole article once for a revision', async () => {
    const store = storeOf();
    const reader = readerOf(store);
    vi.mocked(readLinks).mockResolvedValue(new Map([['Haus Q1', ['Goethe', 'Weimar']]]));
    vi.mocked(readFurther).mockResolvedValue('Goethe wohnte hier.');
    const articles = await reader.articles(editions('Q1'));
    for (let twice = 0; twice < 2; twice += 1) {
      await reader.links(['Q1'], articles);
      await reader.further(['Q1'], articles);
    }
    expect(articles.get('Q1')).toMatchObject({ links: ['Goethe', 'Weimar'], further: 'Goethe wohnte hier.' });
    expect(store.held.get('Q1')).toMatchObject({ links: ['Goethe', 'Weimar'], further: 'Goethe wohnte hier.' });
    expect(readLinks).toHaveBeenCalledTimes(1);
    expect(readFurther).toHaveBeenCalledTimes(1);
  });

  it('looks each linked title up once, and keeps a title that is no person as none', async () => {
    const store = storeOf();
    vi.mocked(readItems).mockResolvedValue(new Map([['Goethe', 'Q5879'], ['Weimar', 'Q3955'], ['Rotlink', null]]));
    vi.mocked(peopleAmong).mockResolvedValue(new Map([['Q5879', null]]));
    const asked = new Map([['dewiki', new Set(['Goethe', 'Weimar', 'Rotlink'])]]);
    const people = await readerOf(store).people(asked);
    expect(Object.fromEntries(people.get('dewiki')!)).toEqual({ Goethe: { wikidata: 'Q5879', name: 'Goethe' }, Weimar: null, Rotlink: null });
    await readerOf(store).people(asked);
    expect(readItems).toHaveBeenCalledTimes(1);
  });

  it('asks live of an English title the dumps know no page of, as one that redirects to a person', async () => {
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ title: 'Tel Aviv', item: 'Q33935' }, { title: 'Bialik Prize', item: null }] } as never);
    vi.mocked(readItems).mockResolvedValue(new Map([['Hayyim Nahman Bialik', 'Q359705']]));
    vi.mocked(peopleAmong).mockResolvedValue(new Map([['Q359705', 'Hayim Nahman Bialik']]));
    const people = await readerOf(storeOf()).people(new Map([['enwiki', new Set(['Tel Aviv', 'Bialik Prize', 'Hayyim Nahman Bialik'])]]));
    expect(vi.mocked(readItems).mock.calls.map(([, wiki, titles]) => [wiki, titles])).toEqual([['enwiki', ['Hayyim Nahman Bialik']]]);
    expect(Object.fromEntries(people.get('enwiki')!)).toEqual({
      'Tel Aviv': null, 'Bialik Prize': null, 'Hayyim Nahman Bialik': { wikidata: 'Q359705', name: 'Hayim Nahman Bialik' },
    });
  });

  it('keeps nothing of what an answer left out, and asks it again', async () => {
    const store = storeOf();
    vi.mocked(readItems).mockResolvedValue(new Map([['Goethe', 'Q5879']]));
    vi.mocked(peopleAmong).mockResolvedValue(new Map([['Q5879', 'Goethe']]));
    vi.mocked(readLinks).mockResolvedValue(new Map());
    const reader = readerOf(store);
    const asked = new Map([['dewiki', new Set(['Goethe', 'Weimar'])]]);
    expect([...(await reader.people(asked)).get('dewiki')!.keys()]).toEqual(['Goethe']);
    await reader.people(asked);
    expect(vi.mocked(readItems).mock.calls.map(([, , titles]) => titles)).toEqual([['Goethe', 'Weimar'], ['Weimar']]);

    const articles = await reader.articles(editions('Q1'));
    await reader.links(['Q1'], articles);
    expect(articles.get('Q1')).toMatchObject({ links: null });
  });
});
