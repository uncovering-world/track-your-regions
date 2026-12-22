import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetActionApiTurn } from '../../wikimediaApi.js';
import { WaitBudget } from '../wikidataUtils.js';
import { readFurther, readItems, readLinks, readOpenings, readRevisions, type WikipediaDoor } from './wikipedia.js';

/** A door that answers these bodies in turn, and what each question asked. */
function doorOf(...answers: object[]) {
  const asked: { host: string; params: URLSearchParams }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const { host, pathname } = new URL(String(url));
    if (pathname === '/robots.txt') return new Response('', { status: 404 });
    asked.push({ host, params: new URLSearchParams(String(init?.body)) });
    return new Response(JSON.stringify(answers[asked.length - 1]), { status: 200 });
  });
  return { door: { userAgent: 'test/1.0', budget: new WaitBudget(0), fetchImpl: fetchImpl as unknown as typeof fetch }, asked };
}

beforeEach(() => { resetActionApiTurn(); });

describe('what a run asks Wikipedia of a house (ADR-0293 decision 4)', () => {
  it('reads openings on one line, follows a redirect, and tells a page that is gone', async () => {
    const { door, asked } = doorOf({ query: {
      redirects: [{ from: 'Casa Azul', to: 'Frida Kahlo Museum' }],
      pages: [{ title: 'Frida Kahlo Museum', lastrevid: 12, extract: 'The Blue House\n\nis a museum.' }, { title: 'Gone', missing: true }],
    } });
    expect(Object.fromEntries(await readOpenings(door, 'enwiki', ['Casa Azul', 'Gone']))).toEqual({
      'Casa Azul': { revision: 12, opening: 'The Blue House is a museum.' }, Gone: { revision: null, opening: '' },
    });
    expect(asked[0].host).toBe('en.wikipedia.org');
    expect(asked[0].params.get('titles')).toBe('Casa Azul|Gone');
  });

  it('reads the links of several articles through every continuation', async () => {
    const { door, asked } = doorOf(
      { query: { pages: [{ title: 'A', links: [{ title: 'Goethe' }] }] }, continue: { plcontinue: '1|0|H', continue: '||' } },
      { query: { pages: [{ title: 'A', links: [{ title: 'Herder' }] }, { title: 'B', links: [{ title: 'Schiller' }] }] } },
    );
    expect(Object.fromEntries(await readLinks(door, 'dewiki', ['A', 'B']))).toEqual({ A: ['Goethe', 'Herder'], B: ['Schiller'] });
    expect(asked[1].params.get('plcontinue')).toBe('1|0|H');
  });

  it('reads one whole article, revisions, and the items of linked titles', async () => {
    const { door } = doorOf(
      { query: { pages: [{ title: 'A', extract: 'All of it.' }] } },
      { query: { pages: [{ title: 'A', lastrevid: 7 }] } },
      { query: { pages: [{ title: 'Goethe', pageprops: { wikibase_item: 'Q5879' } }, { title: 'Nowhere', missing: true }] } },
    );
    expect(await readFurther(door, 'ruwiki', 'A')).toBe('All of it.');
    expect(Object.fromEntries(await readRevisions(door, 'ruwiki', ['A']))).toEqual({ A: 7 });
    expect(Object.fromEntries(await readItems(door, 'ruwiki', ['Goethe', 'Nowhere']))).toEqual({ Goethe: 'Q5879', Nowhere: null });
  });

  it.each(['maxlag', 'cirrussearch-too-busy-error'])('throws on an HTTP 200 that says %s, and reads nothing as empty', async (code) => {
    const refusal = { error: { code, info: 'Try again later' } };
    const asks = [
      (door: WikipediaDoor) => readOpenings(door, 'enwiki', ['A']), (door: WikipediaDoor) => readFurther(door, 'enwiki', 'A'),
      (door: WikipediaDoor) => readRevisions(door, 'enwiki', ['A']), (door: WikipediaDoor) => readLinks(door, 'enwiki', ['A']),
      (door: WikipediaDoor) => readItems(door, 'enwiki', ['A']),
    ];
    for (const ask of asks) {
      resetActionApiTurn();
      await expect(ask(doorOf(refusal).door)).rejects.toThrow('could not be read');
    }
  });

  it('leaves out a page or a text an answer does not hold, and never reads it as empty', async () => {
    const { door } = doorOf(
      { query: { pages: [{ title: 'A', lastrevid: 7 }] } }, { query: { pages: [{ title: 'A' }] } },
      { batchcomplete: true }, { batchcomplete: true },
      { batchcomplete: true },
    );
    expect((await readOpenings(door, 'enwiki', ['A', 'B'])).size).toBe(0);
    expect((await readRevisions(door, 'enwiki', ['A', 'B'])).size).toBe(0);
    expect((await readLinks(door, 'enwiki', ['A'])).size).toBe(0);
    expect((await readItems(door, 'enwiki', ['A'])).size).toBe(0);
    await expect(readFurther(door, 'enwiki', 'A')).rejects.toThrow('Wikipedia answered without the article A');
  });
});
