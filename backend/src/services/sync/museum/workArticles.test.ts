import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The article a work links (#2717), chosen from its sitelinks as the subset
 * holds them on the development database: the Mona Lisa has an English
 * article; Bruegel's Head of an Old Peasant Woman in the Alte Pinakothek
 * (Q3985190) has eight editions and no English one, read most in Italian
 * (1,828 views over the year) and 624 times in German; the Pfirtscher
 * Altarpiece's Saint Erasmus panel there (Q29906221) has no article at all.
 */

const mocks = vi.hoisted(() => ({
  fetchWikipediaArticles: vi.fn(),
  readershipYear: vi.fn(),
  editionViews: vi.fn(),
}));
vi.mock('../wikidataQueries.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../wikidataQueries.js')>(),
  fetchWikipediaArticles: mocks.fetchWikipediaArticles,
}));
vi.mock('../../dumps/readership/workReadership.js', () => ({
  readershipYear: mocks.readershipYear,
  editionViews: mocks.editionViews,
}));

import { withArticles } from './workArticles.js';
import type { ProcessedContent } from '../types.js';
import type { QueryRunner } from '../wikidataQueries.js';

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
/** The year's counted editions, most read first, as `countedEditions` orders them; the choice among them is `articleChoice.test.ts`'s. */
const EDITIONS = ['enwiki', 'jawiki', 'dewiki', 'eswiki', 'ruwiki', 'frwiki', 'itwiki', 'plwiki', 'nlwiki'];

describe('withArticles', () => {
  const run: QueryRunner = { sparql: vi.fn(), phase: vi.fn(), step: vi.fn(async () => {}) };
  const work = (externalId: string, name: string): ProcessedContent => ({
    externalId, name, treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 8,
  } as unknown as ProcessedContent);

  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map([['Q12418', MONA_LISA], ['Q3985190', HEAD_OF_PEASANT]]));
    mocks.readershipYear.mockResolvedValue({ months: ['2026-10-01'], editions: EDITIONS, fold: '' });
    mocks.editionViews.mockResolvedValue(new Map([['Q3985190', HEAD_OF_PEASANT_VIEWS]]));
  });

  it('links a work with no English article to the one read most, a work with none to nothing, and keeps an English one', async () => {
    const headOfPeasant = work('Q3985190', 'Head of an Old Peasant Woman');
    const unwritten = work('Q29906221', 'Pfirtscher Altarpiece: Saint Erasmus');
    const monaLisa = work('Q12418', 'Mona Lisa');
    await withArticles(run, [headOfPeasant, unwritten, monaLisa]);
    expect(headOfPeasant.wikipediaUrl).toBe('https://it.wikipedia.org/wiki/Testa_di_vecchia_contadina');
    expect(unwritten.wikipediaUrl).toBeNull();
    expect(monaLisa.wikipediaUrl).toBe('https://en.wikipedia.org/wiki/Mona_Lisa');
    // Only a work with no English article asks its readers.
    expect(mocks.editionViews).toHaveBeenCalledWith(expect.anything(), ['Q3985190']);
  });

  it('asks no readers where every work has an English article or none', async () => {
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map([['Q12418', MONA_LISA]]));
    const monaLisa = work('Q12418', 'Mona Lisa');
    await withArticles(run, [monaLisa, work('Q29906221', 'Pfirtscher Altarpiece: Saint Erasmus')]);
    expect(monaLisa.wikipediaUrl).toBe('https://en.wikipedia.org/wiki/Mona_Lisa');
    expect(mocks.readershipYear).not.toHaveBeenCalled();
  });

  it('reads a work two places hold once', async () => {
    const headOfPeasant = work('Q3985190', 'Head of an Old Peasant Woman');
    await withArticles(run, [headOfPeasant, headOfPeasant]);
    expect(mocks.fetchWikipediaArticles).toHaveBeenCalledWith(run.sparql, ['Q3985190'], run.step);
  });
});
