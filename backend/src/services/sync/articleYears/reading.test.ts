import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../jev/jevClient.js', async (actual) => ({
  ...(await actual<typeof import('../../jev/jevClient.js')>()), jevConfigured: vi.fn(() => true), askJevChoices: vi.fn(),
}));
vi.mock('../places/articleOpenings.js', () => ({ wholeArticlesOfRun: vi.fn() }));
vi.mock('../wikidataQueries.js', async (actual) => ({
  ...(await actual<typeof import('../wikidataQueries.js')>()), fetchWikipediaArticles: vi.fn(),
}));
vi.mock('./readingStore.js', () => ({ databaseArticleYears: { kept: vi.fn(), keep: vi.fn() } }));

import { askJevChoices, jevConfigured, JEV_MODEL } from '../../jev/jevClient.js';
import { countingLiveRequests, liveRequestsOfRun, mayAskLive, spendLiveRequest } from '../../liveRequests.js';
import type { LifetimeView } from '../lifetimeWrites.js';
import { wholeArticlesOfRun } from '../places/articleOpenings.js';
import { LeadsRead } from '../places/warNarrowing.js';
import { fetchWikipediaArticles } from '../wikidataQueries.js';
import { ARTICLE_YEAR_REQUESTS, withArticleYears } from './reading.js';
import { databaseArticleYears, type KeptYear } from './readingStore.js';

/** What a run reads of its places' articles, and what it makes of an article it could not read (#3477, ADR-0362). */

const STOOD = [{
  from: { year: 1609, month: null, day: null, span: null, circa: false, property: 'P571', statement: null }, ended: false, until: null, ending: null, what: null,
}];
const view = (built = true): LifetimeView => ({ place: { stood: STOOD }, ...(built ? { built: true } : {}) });
const TEXT = 'The mosque was begun in 1609 and completed in 1617.';
const kept = new Map<string, KeptYear>();

/** What the door gives of the articles asked for. */
function door({ texts = { 'Blue Mosque': TEXT }, absent = [], failed = [] }: { texts?: Record<string, string>; absent?: string[]; failed?: string[] } = {}) {
  const read = new LeadsRead();
  for (const [title, wikitext] of Object.entries(texts)) read.set(title, { wikitext, revid: 7 });
  for (const title of absent) read.absent.add(title);
  for (const title of failed) read.failed.add(title);
  const asked = vi.fn(async () => read);
  vi.mocked(wholeArticlesOfRun).mockReturnValue(asked);
  return asked;
}
const run = (views = new Map([['1', view()]]), isCancelled = () => false) =>
  withArticleYears(views, () => 'Q80541', { sparql: vi.fn(), userAgent: 'test', isCancelled });
const startOf = ({ views }: Awaited<ReturnType<typeof run>>) => views.get('1')?.place.stood?.at(-1)?.from;

beforeEach(() => {
  vi.clearAllMocks();
  kept.clear();
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(fetchWikipediaArticles).mockResolvedValue(new Map([['Q80541', { enwiki: 'Blue Mosque', dewiki: 'Blaue Moschee' }]]));
  vi.mocked(databaseArticleYears.kept).mockImplementation(async () => new Map(kept));
  vi.mocked(databaseArticleYears.keep).mockImplementation(async ({ key, answer, revision }) => { if (answer) kept.set(key, { ...answer, revision }); });
  vi.mocked(askJevChoices).mockResolvedValue({
    answers: { year: { choice: 'y1617', confidence: 0.97, probabilities: {} } }, model: JEV_MODEL, inputTokens: 900,
  } as unknown as Awaited<ReturnType<typeof askJevChoices>>);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('a run over a built place with an English article', () => {
  it('gives it the year the article says, with the article and the revision asked about', async () => {
    door();
    const read = await run();
    expect(startOf(read)).toMatchObject({ year: 1617, statement: null, article: { url: 'https://en.wikipedia.org/wiki/Blue_Mosque', revision: 7 } });
    expect(read.tally).toEqual({ places: 1, unread: 0, why: null });
  });

  it('asks nothing again about an article that did not change', async () => {
    door();
    await run();
    expect(startOf(await run())).toMatchObject({ year: 1617 });
    expect(askJevChoices).toHaveBeenCalledTimes(1);
    door({ texts: { 'Blue Mosque': `${TEXT} It was built of stone.` } });
    await run();
    expect(askJevChoices).toHaveBeenCalledTimes(2);
  });

  it('reads no article of a place that is not built, or is a designation\'s', async () => {
    const articles = door();
    const read = await run(new Map([['1', view(false)]]));
    expect([startOf(read)?.year, read.tally]).toEqual([1609, null]);
    expect(articles).not.toHaveBeenCalled();
    expect(askJevChoices).not.toHaveBeenCalled();
  });

  it('leaves the source\'s date where the article\'s own category names another year', async () => {
    const filed = (year: number) => ({ texts: { 'Blue Mosque': `${TEXT}\n[[Category:Mosques completed in ${year}]]` } });
    door(filed(1883));
    const read = await run();
    expect(read.views.get('1')).toEqual(view());
    expect(read.tally?.unread).toBe(0);
    door(filed(1616));
    expect(startOf(await run())).toMatchObject({ year: 1617 });
  });

  it('leaves the source\'s date where there is no article, or it says no year', async () => {
    const answers: Parameters<typeof door>[0][] = [{ texts: {}, absent: ['Blue Mosque'] }, { texts: { 'Blue Mosque': 'A mosque.' } }];
    for (const given of answers) {
      door(given);
      const read = await run();
      expect(read.views.get('1')).toEqual(view());
      expect(read.tally?.unread).toBe(0);
    }
  });
});

describe('a place whose article was not read, or Jev did not answer about', () => {
  const unread = { ...view(), articleUnread: true };

  it.each([
    ['the article failed', { texts: {}, failed: ['Blue Mosque'] }, 'articles'],
    ['the edition refuses a model', { texts: {} }, 'articles'],
  ])('is marked where %s', async (_what, given, why) => {
    door(given);
    const read = await run();
    expect(read.views.get('1')).toEqual(unread);
    expect(read.tally).toEqual({ places: 1, unread: 1, why });
  });

  it('is marked where Jev fails', async () => {
    door();
    vi.mocked(askJevChoices).mockRejectedValue(new Error('down'));
    const read = await run();
    expect(read.views.get('1')).toEqual(unread);
    expect(read.tally?.why).toBe('failed');
  });

  it('is marked, and no article fetched, where this deployment asks no Jev', async () => {
    vi.mocked(jevConfigured).mockReturnValue(false);
    const articles = door();
    const read = await run();
    expect(read.views.get('1')).toEqual(unread);
    expect(read.tally?.why).toBe('not-configured');
    expect(articles).not.toHaveBeenCalled();
  });

  it('is marked where the step fails or is cancelled', async () => {
    vi.mocked(fetchWikipediaArticles).mockRejectedValue(new Error('no Wikidata'));
    expect((await run()).tally).toEqual({ places: 1, unread: 1, why: 'step' });
    vi.mocked(fetchWikipediaArticles).mockResolvedValue(new Map([['Q80541', { enwiki: 'Blue Mosque' }]]));
    door();
    const cancelled = await run(undefined, () => true);
    expect(cancelled.tally).toEqual({ places: 1, unread: 1, why: 'cancelled' });
    expect(askJevChoices).not.toHaveBeenCalled();
  });
});

describe('the requests it sends', () => {
  it('are its own, and take none from the run\'s share', async () => {
    vi.mocked(wholeArticlesOfRun).mockReturnValue(async () => {
      for (let n = 0; n < ARTICLE_YEAR_REQUESTS; n += 1) spendLiveRequest('https://en.wikipedia.org/w/api.php');
      expect(mayAskLive()).toBe(false);
      return new LeadsRead();
    });
    await countingLiveRequests(async () => {
      expect((await run()).tally?.why).toBe('requests');
      for (let n = 0; n < 3; n += 1) spendLiveRequest('https://en.wikipedia.org/w/api.php');
      expect(mayAskLive()).toBe(false);
      expect(liveRequestsOfRun()).toMatchObject({ total: ARTICLE_YEAR_REQUESTS + 3, share: ARTICLE_YEAR_REQUESTS + 3 });
    }, 3);
  });
});
