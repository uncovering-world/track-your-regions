/**
 * The article an Archaeology place stores where its item has no English one
 * (#1964): the doors read the English articles they find categories and
 * holdings by, and the article in another language is chosen after them
 * (`withPlaceArticles`, `articleChoice.ts`). The fixture is
 * `pipelineFixture.ts`'s; Troy is written up in this spec only in German and
 * Turkish, and the year reads it most in Turkish.
 */

import { describe, it, expect, vi } from 'vitest';
import { collect, world } from './pipelineFixture.js';

vi.mock('../../dumps/readership/workReadership.js', () => ({
  readershipYear: vi.fn(async () => ({ months: ['2026-11-01'], editions: ['enwiki', 'dewiki', 'trwiki'], fold: '' })),
  editionViews: vi.fn(async () => new Map([['Q22647', new Map([['trwiki', 9000], ['dewiki', 3000]])]])),
}));
// What the place holds: this world holds no place.
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn(async () => ({ rows: [] })) } }));

describe('collectArchaeology', () => {
  it('gives a site with no English article the one read most in another language, and keeps an English one', async () => {
    const w = world();
    delete w.sites.Q22647.articleUrl;
    w.sitelinks = { Q22647: { dewiki: 'Troja', trwiki: 'Truva' } };
    const result = await collect(w);

    expect(result.items.find((i) => i.qid === 'Q22647')?.articleUrl).toBe('https://tr.wikipedia.org/wiki/Truva');
    expect(result.items.find((i) => i.qid === 'Q19675')?.articleUrl).toBe('https://en.wikipedia.org/wiki/Louvre');
  });
});
