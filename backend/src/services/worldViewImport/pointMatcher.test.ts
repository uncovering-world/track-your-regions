/**
 * A region is matched by all of its article's markers or by none (#3389). A
 * marker with a Wikidata id alone takes its coordinate from the item, and an
 * item Wikidata did not answer for is not one without a coordinate: matched
 * without it, the region would be offered divisions its other markers rule
 * out, and the points kept with it would be read as all it has.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetActionApiTurn } from '../wikimediaApi.js';

const poolQuery = vi.fn();
vi.mock('../../db/index.js', () => ({ pool: { query: (...args: unknown[]) => poolQuery(...args), connect: vi.fn() } }));

const { pointMatchRegion, resolveMarkerCoordinates } = await import('./pointMatcher.js');

const WIKITEXT = [
  '{{marker|type=city|name=[[Petrozavodsk]]|lat=61.78|long=34.35|wikidata=Q1895}}',
  '{{marker|type=city|name=[[Kizhi]]|wikidata=Q189896}}',
  '{{geo|62|34}}',
].join('\n');

const refused = (code: string) => new Response(JSON.stringify({ error: { code, info: 'No' } }));

/** Wikivoyage's page as it is unless another answer is given, and Wikidata's answer about the items as given. */
function wikidataAnswers(answer: () => Response, page = () => new Response(JSON.stringify({ parse: { wikitext: { '*': WIKITEXT } } }))): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    return url.includes('wikivoyage') ? page() : answer();
  }));
}

const settled = async <T>(read: Promise<T>): Promise<T | Error> => {
  const outcome = read.catch((error: unknown) => error as Error);
  await vi.runAllTimersAsync();
  return outcome;
};
const writes = () => poolQuery.mock.calls.filter(([sql]) => /INSERT|UPDATE/.test(String(sql)));

beforeEach(() => {
  resetActionApiTurn();
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql: string) => ({
    rows: /FROM region_import_state/.test(sql)
      ? [{ source_url: 'https://en.wikivoyage.org/wiki/Karelia', is_leaf: true, parent_region_id: null }] : [],
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a region whose items Wikidata does not answer for', () => {
  it.each([
    ['another shape', () => new Response(JSON.stringify({ entities: { Q189896: { claims: { P625: 'here' } } } }))],
    ['a page that is not JSON', () => new Response('<html></html>')],
    ['a refusal', () => new Response('', { status: 403 })],
    ['a refusal sent with HTTP 200', () => refused('maxlag')],
  ])('writes no point and no suggestion on %s', async (_what, answer) => {
    wikidataAnswers(answer);
    const error = await settled(pointMatchRegion(5, 7002));
    expect((error as Error).message).toMatch(/^Wikidata did not answer for 1 of the markers of "Karelia"/);
    expect(writes()).toEqual([]);
  });

  it('is told from an item with no coordinate, which the region is matched without', async () => {
    wikidataAnswers(() => new Response(JSON.stringify({ entities: { Q189896: { claims: [] } } })));
    await settled(pointMatchRegion(5, 7002));
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(String((writes()[0][1] as unknown[])[0]))).toEqual([expect.objectContaining({ lat: 61.78, lon: 34.35 })]);
  });

  it('asks for no item by an id that is not one, which would have every other item refused', async () => {
    wikidataAnswers(() => refused('no-such-entity'));
    const markers = [{ name: 'Kizhi', lat: null, lon: null, wikidataId: 'Kizhi' }];
    expect(await settled(resolveMarkerCoordinates(markers))).toEqual({ points: [], unread: 0 });
  });

  it('still gives the points it has to a reader that only shows them', async () => {
    wikidataAnswers(() => new Response('', { status: 403 }));
    const read = await settled(resolveMarkerCoordinates([
      { name: 'Petrozavodsk', lat: 61.78, lon: 34.35, wikidataId: 'Q1895' },
      { name: 'Kizhi', lat: null, lon: null, wikidataId: 'Q189896' },
    ]));
    expect(read).toEqual({ points: [expect.objectContaining({ name: 'Petrozavodsk' })], unread: 1 });
  });
});

describe('a region whose article Wikivoyage does not give', () => {
  it.each([
    ['a refusal sent with HTTP 200', () => refused('ratelimited')],
    ['an outage', () => new Response('', { status: 503 })],
  ])('is a failed match on %s, not one that found nothing', async (_what, page) => {
    wikidataAnswers(() => new Response('{}'), page);
    expect(await settled(pointMatchRegion(5, 7002))).toBeInstanceOf(Error);
    expect(writes()).toEqual([]);
  });

  it('has no markers where there is no such page', async () => {
    wikidataAnswers(() => new Response('{}'), () => refused('missingtitle'));
    expect(await settled(pointMatchRegion(5, 7002))).toMatchObject({ found: 0 });
  });
});
