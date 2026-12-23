/**
 * What a run is left with when a service it reads changes its answer (#3389):
 * each client a run asks through, given an answer of another shape, fails that
 * read the way an outage does. None of them reads it as "nothing there", which
 * a run would take for a place that is gone, an item with no label or a
 * picture nobody took.
 *
 * Asked through the real transport with `fetch` stubbed. `robots.txt` is
 * absent, so every question is sent, and it is sent once: asked again, a
 * service would answer the same.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('./articleChoice.js', () => ({ otherLanguageArticles: vi.fn(async () => new Map()) }));
vi.mock('../ai/spendingLimit.js', () => ({ assertWithinSpendingLimit: vi.fn(async () => undefined) }));

import { resetActionApiTurn } from '../wikimediaApi.js';
import { askJevChoices } from '../jev/jevClient.js';
import { readLimesRomania } from './componentTables/limesRomania.js';
import { contentsOf, labelsOf } from './componentItemQueries.js';
import { fetchCommonsCredits, fetchOneCommonsCredit } from './imageCredit.js';
import { fetchLeads } from './places/warNarrowing.js';
import { overpassOsmDoor, resetOverpassTurn } from './osm/overpassOsm.js';
import { qleverOsmDoor } from './osm/qleverOsm.js';
import { commonsPhotoDoor } from './visit/commonsPhotos.js';
import { articleLeads } from './visit/visitReading.js';
import { sparqlQuery, WaitBudget } from './wikidataUtils.js';
import { resolveWikipediaArticles } from './wikipediaArticles.js';
import { fetchWikipediaCategories } from './wikipediaCategories.js';
import { liveReads } from './wikipediaCategoryMembers.js';

const asked: string[] = [];

/** Every question answered with `body`, and no host with a `robots.txt`. */
function answering(body: string): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    if (String(input).endsWith('/robots.txt')) return new Response('', { status: 404 });
    asked.push(String(input));
    return new Response(body);
  }));
}

/** What a read came to, its pauses run through. */
async function outcome<T>(read: Promise<T>): Promise<T | Error> {
  const settled = read.catch((error: unknown) => error as Error);
  await vi.runAllTimersAsync();
  return settled;
}

const budget = () => new WaitBudget(900_000);
const options = { userAgent: 'test' };
const progress = () => ({ cancel: false, statusMessage: '' });

beforeEach(() => {
  asked.length = 0;
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  resetActionApiTurn();
  resetOverpassTurn();
  vi.stubEnv('JEV_API_KEY', 'test-key');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a read that ends the run\'s step, naming the service and the path', () => {
  const cases: Array<[string, unknown, () => Promise<unknown>, RegExp]> = [
    ['Wikidata\'s query service', { results: { bindings: [{ item: { value: 'Q1' } }, { item: { value: null } }] } },
      () => sparqlQuery('SELECT * {}', '[Test]'),
      /^Wikidata answered with a shape .*: results\.bindings\[1\]\.item\.value is not of the type string$/],
    ['the OpenStreetMap mirror', { results: { bindings: [{ q: 'Q1' }] } },
      () => qleverOsmDoor(progress(), budget()).send('SELECT * {}'),
      /^OpenStreetMap answered with a shape .*: results\.bindings\[0\]\.q /],
    ['an article\'s categories', { query: { pages: [{ title: 'Louvre', categories: ['Museums'] }] } },
      () => fetchWikipediaCategories(['Louvre'], options),
      /the batch of 1 from "Louvre" could not be read: Wikipedia answered with a shape .*: query\.pages\[0\]\.categories\[0\]/],
    ['a category\'s articles', { query: { pages: [{ title: 'Louvre', pageprops: 'Q19675' }] } },
      () => liveReads(options, budget()).pages('Category:Museums'),
      /could not be read: Wikipedia answered with a shape .*: query\.pages\[0\]\.pageprops/],
    ['the list of Wikipedias', { sitematrix: { count: 2, 0: { code: 'en', site: 'wiki' } } },
      () => resolveWikipediaArticles(['en:Louvre'], options),
      /the list of Wikipedias could not be read: Wikipedia answered with a shape .*: sitematrix\.0/],
    ['the labels of candidate items', { entities: { Q1: { labels: { en: 'Universe' } } } },
      () => labelsOf(['Q1'], { budget: budget() }),
      /could not be read: Wikidata answered with a shape .*: entities\.Q1\.labels\.en/],
    ['the contents of confirmed items', { entities: { Q1: { claims: { P18: 'A.jpg' } } } },
      () => contentsOf(['Q1'], { budget: budget() }),
      /could not be read: Wikidata answered with a shape .*: entities\.Q1\.claims\.P18/],
    ['the files of a category', { query: { pages: 'none' } },
      () => commonsPhotoDoor(options)(JSON.stringify({ category: 'Roman Baths', lat: 51.38, lon: -2.36 }), { kind: 'photos', label: 'a test' }),
      /could not be read: Wikimedia Commons answered with a shape .*: query\.pages/],
    ['Jev', { answers: ['same'] },
      () => askJevChoices({ name: 'A' }, { pick: { instructions: 'x', criteria: { same: 'the same' } } }),
      /^Jev answered with a shape .*: answers /],
  ];

  it.each(cases)('%s', async (_what, body, read, message) => {
    answering(JSON.stringify(body));
    const error = await outcome(read());
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(message);
    expect(asked).toHaveLength(1);
  });

  it('Overpass, each instance asked once', async () => {
    answering(JSON.stringify({ elements: [{ type: 'way', id: 'w1' }] }));
    const error = await outcome(overpassOsmDoor(progress(), budget()).send('[out:json];'));
    expect((error as Error).message).toMatch(/OpenStreetMap answered with a shape .*: elements\[0\]\.id is not of the type number/);
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('Romania\'s table, whose page no longer holds one', async () => {
    answering('<html><body>Pagina a fost mutată</body></html>');
    expect((await outcome(readLimesRomania()) as Error).message)
      .toBe('Limes Romania answered with a page without the table its reader knows');
  });
});

describe('a read a run goes on without, told from one that found nothing', () => {
  const WAR = 'Basra Memorial';

  it('an article\'s lead is named as failed, so its war stays', async () => {
    answering(JSON.stringify({ query: { pages: [{ title: WAR, revisions: [{ revid: '7', slots: { main: { content: 'It…' } } }] }] } }));
    const leads = await outcome(fetchLeads([WAR], { ...options, budget: budget() }));
    expect(leads).toHaveProperty('size', 0);
    expect(leads).toHaveProperty('failed', new Set([WAR]));
  });

  it('a place\'s lead is absent rather than null, so it reads as not read', async () => {
    answering(JSON.stringify({ query: { pages: [{ title: WAR, extract: { text: 'It…' } }] } }));
    const leads = await outcome(articleLeads(['https://en.wikipedia.org/wiki/Basra_Memorial', null], options, budget()));
    expect(leads).toEqual(new Map([[null, null]]));
  });

  it('a picture\'s credit is absent, so the stored one is sent again, and a curator is not told the file is gone', async () => {
    answering(JSON.stringify({ query: { pages: [{ title: 'File:A.jpg', imageinfo: [{ extmetadata: { Artist: 'Anna' } }] }] } }));
    const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg';
    expect(await outcome(fetchCommonsCredits([url], { ...options, budget: budget() }))).toEqual(new Map());
    expect(await outcome(fetchOneCommonsCredit(url, { ...options, budget: budget() }))).toBeNull();
  });
});

describe('what the services do send', () => {
  it('a map with nothing in it as an empty list, which is a file with no credit and an item with no label', async () => {
    const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg';
    answering(JSON.stringify({ query: { pages: [{ title: 'File:A.jpg', imageinfo: [{ extmetadata: [] }] }] } }));
    expect((await outcome(fetchCommonsCredits([url], { ...options, budget: budget() })) as Map<string, unknown>).get(url))
      .toMatchObject({ author: null, license: null });
    answering(JSON.stringify({ entities: { Q1: { labels: [], aliases: [] } } }));
    expect(await outcome(labelsOf(['Q1'], { budget: budget() }))).toEqual(new Map([['Q1', { all: [], everyName: [], english: null }]]));
    answering(JSON.stringify({ entities: { Q1: { labels: [], descriptions: [], sitelinks: [], claims: [] } } }));
    expect((await outcome(contentsOf(['Q1'], { budget: budget() })) as Map<string, unknown>).get('Q1'))
      .toMatchObject({ image: null, label: null, article: null, point: null });
  });

  it('a number among a file\'s own fields, read as its text', async () => {
    const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg';
    answering(JSON.stringify({ query: { pages: [{ title: 'File:A.jpg', imageinfo: [{ extmetadata: { Artist: { value: 1917 } } }] }] } }));
    expect((await outcome(fetchCommonsCredits([url], { ...options, budget: budget() })) as Map<string, unknown>).get(url))
      .toMatchObject({ author: '1917' });
  });

  it('a site matrix with its count and its special wikis beside the languages', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Response(JSON.stringify(String(init?.body).includes('sitematrix')
        ? { sitematrix: { count: 1009, 0: { code: 'de', site: [{ code: 'wiki' }] }, specials: [{ code: 'commons' }] } }
        : { query: { pages: [{ title: 'Louvre', pageprops: { wikibase_item: 'Q19675' } }] } }));
    }));
    expect(await outcome(resolveWikipediaArticles(['de:Louvre'], options))).toEqual(new Map([['de:Louvre', 'Q19675']]));
  });

  it('a continuation whose markers are numbers, sent back as text', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).endsWith('/robots.txt')) return new Response('', { status: 404 });
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ query: { pages: [] }, ...(bodies.length === 1 ? { continue: { gcmoffset: 50 } } : {}) }));
    }));
    await outcome(liveReads(options, budget()).pages('Category:Museums'));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toContain('gcmoffset=50');
  });
});

describe('a refusal the Action API sends with HTTP 200, which holds no answer', () => {
  const REFUSED = JSON.stringify({ error: { code: 'badvalue', info: 'Unrecognized value' } });
  const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg';

  it.each<[string, () => Promise<unknown>, string]>([
    ['an article\'s categories', () => fetchWikipediaCategories(['Louvre'], options), 'Wikipedia'],
    ['a category\'s articles', () => liveReads(options, budget()).pages('Category:Museums'), 'Wikipedia'],
    ['the articles behind a map\'s tags', () => resolveWikipediaArticles(['en:Louvre'], options), 'Wikipedia'],
    ['the labels of candidate items', () => labelsOf(['Q1'], { budget: budget() }), 'Wikidata'],
    ['the contents of confirmed items', () => contentsOf(['Q1'], { budget: budget() }), 'Wikidata'],
    ['the files of a category',
      () => commonsPhotoDoor(options)(JSON.stringify({ category: 'Roman Baths', lat: 51.38, lon: -2.36 }), { kind: 'photos', label: 'a test' }),
      'Wikimedia Commons'],
  ])('fails %s, asked once', async (_what, read, wiki) => {
    answering(REFUSED);
    expect((await outcome(read()) as Error).message).toContain(`${wiki} answered with a refusal: badvalue`);
    expect(asked).toHaveLength(1);
  });

  it('leaves the leads unread, not absent', async () => {
    answering(REFUSED);
    expect(await outcome(fetchLeads(['Basra Memorial'], { ...options, budget: budget() })))
      .toHaveProperty('failed', new Set(['Basra Memorial']));
    expect(await outcome(articleLeads(['https://en.wikipedia.org/wiki/Basra_Memorial'], options, budget()))).toEqual(new Map());
  });

  it('is waited out by the credits when Commons is busy, and the credit is then read', async () => {
    let busy = 2;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      if (String(input).endsWith('/robots.txt')) return new Response('', { status: 404 });
      asked.push(String(input));
      busy -= 1;
      return new Response(JSON.stringify(busy >= 0
        ? { error: { code: 'maxlag', info: 'Waiting for a database server' } }
        : { query: { pages: [{ title: 'File:A.jpg', imageinfo: [{ extmetadata: { Artist: { value: 'Anna' } } }] }] } }));
    }));
    const waits: string[] = [];
    const credits = await outcome(fetchCommonsCredits([url], { ...options, budget: budget(), onWait: (wait) => waits.push(wait.reason) }));
    expect((credits as Map<string, unknown>).get(url)).toMatchObject({ author: 'Anna' });
    expect(waits).toEqual(['Wikimedia Commons maxlag', 'Wikimedia Commons maxlag']);
  });

  it('is a failed read of a credit that lasts, never a file without one', async () => {
    answering(REFUSED);
    expect(await outcome(fetchCommonsCredits([url], { ...options, budget: budget() }))).toEqual(new Map());
    expect(vi.mocked(console.error).mock.calls.concat(vi.mocked(console.warn).mock.calls).flat().map(String).join('\n'))
      .toContain('Wikimedia Commons answered with a refusal: badvalue');
  });
});
