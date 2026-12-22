/**
 * The children review's reads of Wikivoyage (#3389): an answer of another
 * shape is final, and one that is not JSON is asked again, as an error page
 * that passes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wikitextAnswerSchema } from '../../actionApiAnswer.js';
import { resetActionApiTurn } from '../../wikimediaApi.js';
import { WikivoyageFetcher } from '../fetcher.js';

const params = { action: 'parse', page: 'Karelia', prop: 'wikitext' };
const PAGE = { parse: { title: 'Karelia', wikitext: { '*': '{{Regionlist}}' } } };
let bodies: string[] = [];
let asked = 0;

async function read(): Promise<unknown> {
  const outcome = new WikivoyageFetcher().apiGet(params, wikitextAnswerSchema).catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return outcome;
}

beforeEach(() => {
  asked = 0;
  resetActionApiTurn();
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    if (String(input).endsWith('/robots.txt')) return new Response('', { status: 404 });
    asked += 1;
    return new Response(bodies.shift() ?? '');
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a read of Wikivoyage', () => {
  it('throws on an answer of another shape, asked once', async () => {
    bodies = [JSON.stringify({ parse: { wikitext: '{{Regionlist}}' } })];
    expect(await read()).toMatchObject({ name: 'OutsideAnswerError', service: 'Wikivoyage', kind: 'shape' });
    expect(asked).toBe(1);
  });

  it('asks again after a page that is not JSON', async () => {
    bodies = ['<html>Our servers are down</html>', JSON.stringify(PAGE)];
    expect(await read()).toEqual(PAGE);
    expect(asked).toBe(2);
  });

  it('asks again after a refusal that passes, and throws one that does not or that lasts', async () => {
    const refusal = (code: string) => JSON.stringify({ error: { code, info: 'No' } });
    bodies = [refusal('maxlag'), JSON.stringify(PAGE)];
    expect(await read()).toEqual(PAGE);
    expect(asked).toBe(2);
    bodies = [refusal('permissiondenied')];
    expect(await read()).toMatchObject({ kind: 'refused', message: 'Wikivoyage answered with a refusal: permissiondenied' });
    expect(asked).toBe(3);
    bodies = Array.from({ length: 5 }, () => refusal('maxlag'));
    expect(await read()).toMatchObject({ kind: 'refused', message: 'Wikivoyage answered with a refusal: maxlag' });
  });

  it('reads a page that is not there as an answer without one', async () => {
    bodies = [JSON.stringify({ error: { code: 'missingtitle', info: 'The page you specified doesn\'t exist.' } })];
    expect(await read()).toEqual({});
  });

  it('throws where the wiki never answers, rather than answer an empty page', async () => {
    bodies = [];
    expect(await read()).toMatchObject({ message: 'Wikivoyage did not answer in 5 attempts' });
  });
});
