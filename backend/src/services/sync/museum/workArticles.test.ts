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
  fetchCountryLanguages: vi.fn(),
  readershipYear: vi.fn(),
  editionViews: vi.fn(),
}));
vi.mock('../wikidataQueries.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../wikidataQueries.js')>(),
  fetchWikipediaArticles: mocks.fetchWikipediaArticles,
}));
vi.mock('../places/ownLanguage.js', () => ({ fetchCountryLanguages: mocks.fetchCountryLanguages }));
vi.mock('../../dumps/readership/workReadership.js', () => ({
  readershipYear: mocks.readershipYear,
  editionViews: mocks.editionViews,
}));

import { chosenEdition, withArticles } from './workArticles.js';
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
/** The year's counted editions, most read first, as `countedEditions` orders them. */
const EDITIONS = ['enwiki', 'jawiki', 'dewiki', 'eswiki', 'ruwiki', 'frwiki', 'itwiki', 'plwiki', 'nlwiki'];

describe('chosenEdition', () => {
  it('keeps the English article where there is one, whatever the museum reads', () => {
    expect(chosenEdition(MONA_LISA, { languages: ['fr'], views: new Map([['frwiki', 1e7]]), editions: EDITIONS })).toBe('enwiki');
  });

  it("takes the museum's language ahead of the article read most", () => {
    expect(chosenEdition(HEAD_OF_PEASANT, { languages: ['de'], views: HEAD_OF_PEASANT_VIEWS, editions: EDITIONS })).toBe('dewiki');
  });

  it("goes through the country's languages in order, past one the work is not written in", () => {
    // A museum in Belgium: Dutch, French and German, in Wikidata's order.
    expect(chosenEdition({ frwiki: 'Tête de paysanne', dewiki: 'Kopf einer alten Bäuerin' },
      { languages: ['nl', 'fr', 'de'], views: new Map(), editions: EDITIONS })).toBe('frwiki');
  });

  it('takes the article read most where the museum\'s language has none', () => {
    expect(chosenEdition(HEAD_OF_PEASANT, { languages: ['sv'], views: HEAD_OF_PEASANT_VIEWS, editions: EDITIONS })).toBe('itwiki');
  });

  it('takes the edition with the most readers where no article of the work was read', () => {
    expect(chosenEdition(HEAD_OF_PEASANT, { languages: [], views: new Map(), editions: EDITIONS })).toBe('jawiki');
  });

  it('falls back to the site where no readership year is built', () => {
    expect(chosenEdition(HEAD_OF_PEASANT, { languages: [], views: new Map(), editions: [] })).toBe('dewiki');
  });

  it('chooses nothing for a work with no article', () => {
    expect(chosenEdition({}, { languages: ['de'], views: new Map(), editions: EDITIONS })).toBeNull();
  });
});

describe('withArticles', () => {
  const run: QueryRunner = { sparql: vi.fn(), phase: vi.fn(), step: vi.fn(async () => {}) };
  const work = (externalId: string, name: string): ProcessedContent => ({
    externalId, name, treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 8,
  } as unknown as ProcessedContent);

  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map([['Q12418', MONA_LISA], ['Q3985190', HEAD_OF_PEASANT]]));
    mocks.fetchCountryLanguages.mockResolvedValue(new Map([['Q154568', ['de']]]));
    mocks.readershipYear.mockResolvedValue({ months: ['2026-10-01'], editions: EDITIONS, fold: '' });
    mocks.editionViews.mockResolvedValue(new Map([['Q3985190', HEAD_OF_PEASANT_VIEWS]]));
  });

  it("links a work with only a German article to it, a work with none to nothing, and keeps an English one", async () => {
    const headOfPeasant = work('Q3985190', 'Head of an Old Peasant Woman');
    const unwritten = work('Q29906221', 'Pfirtscher Altarpiece: Saint Erasmus');
    const monaLisa = work('Q12418', 'Mona Lisa');
    await withArticles(run, [
      { place: 'Q154568', works: [headOfPeasant, unwritten] },
      { place: 'Q19675', works: [monaLisa] },
    ]);
    expect(headOfPeasant.wikipediaUrl).toBe('https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin');
    expect(unwritten.wikipediaUrl).toBeNull();
    expect(monaLisa.wikipediaUrl).toBe('https://en.wikipedia.org/wiki/Mona_Lisa');
    // Only the museum of a work with no English article is asked its language, and only that work its readers.
    expect(mocks.fetchCountryLanguages).toHaveBeenCalledWith(run.sparql, ['Q154568']);
    expect(mocks.editionViews).toHaveBeenCalledWith(expect.anything(), ['Q3985190']);
  });

  it('asks neither languages nor readers where every work has an English article or none', async () => {
    mocks.fetchWikipediaArticles.mockResolvedValue(new Map([['Q12418', MONA_LISA]]));
    const monaLisa = work('Q12418', 'Mona Lisa');
    await withArticles(run, [{ place: 'Q19675', works: [monaLisa, work('Q29906221', 'Pfirtscher Altarpiece: Saint Erasmus')] }]);
    expect(monaLisa.wikipediaUrl).toBe('https://en.wikipedia.org/wiki/Mona_Lisa');
    expect(mocks.fetchCountryLanguages).not.toHaveBeenCalled();
    expect(mocks.readershipYear).not.toHaveBeenCalled();
  });

  it('reads a work two museums hold in the language of the first', async () => {
    const headOfPeasant = work('Q3985190', 'Head of an Old Peasant Woman');
    mocks.fetchCountryLanguages.mockResolvedValue(new Map([['Q154568', ['de']], ['Q19675', ['fr']]]));
    await withArticles(run, [
      { place: 'Q154568', works: [headOfPeasant] },
      { place: 'Q19675', works: [headOfPeasant] },
    ]);
    expect(headOfPeasant.wikipediaUrl).toBe('https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin');
  });
});
