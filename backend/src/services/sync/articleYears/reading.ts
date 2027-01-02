/**
 * The year each built place of a run was finished, read by Jev in the place's
 * English Wikipedia article (#3477, ADR-0362), before the run writes its first
 * place.
 *
 * An article is asked about once: again only where the text sent changed, or
 * the question or the model did. What could not be read leaves its place's
 * view marked `articleUnread`, so a year an earlier run read stays; only an
 * article that is not there, or does not say, takes one back.
 */

import { latestDayOnEarth } from '@tyr/shared/lifetime';
import {
  ARTICLE_YEAR_QUESTION_VERSION, articleYearAsk, articleYearAskKey, yearAnswer, yearFinished, type ArticleYearAsk,
} from '../../jev/articleYearQuestion.js';
import { askPairs, type Answered, type AskedPerson, type AskOptions } from '../../jev/askPairs.js';
import { askJevChoices, JEV_MODEL, jevConfigured } from '../../jev/jevClient.js';
import { mayAskLive, withLiveRequestsOfItsOwn } from '../../liveRequests.js';
import type { LifetimeView } from '../lifetimeWrites.js';
import { wholeArticlesOfRun, type Openings } from '../places/articleOpenings.js';
import { articleUrl } from '../subset/values.js';
import type { ArticleYearsTally } from '../types.js';
import type { CategoryOptions } from '../wikipediaCategories.js';
import { chunk, fetchWikipediaArticles, type SparqlFn } from '../wikidataQueries.js';
import { databaseArticleYears, type ArticleYearStore, type KeptYear } from './readingStore.js';
import { contradicted, withArticleStart } from './rule.js';
import { yearsFiled } from './text.js';

/**
 * The most this step asks Wikipedia in one run, fifty articles a request: the
 * largest kind, Places of worship, has about 7,600 places to read. Beside the
 * run's own share, so the articles on World Heritage parts lose none of theirs.
 */
export const ARTICLE_YEAR_REQUESTS = 160;

/** The articles held in memory at once. */
const ARTICLES_AT_ONCE = 500;

/** A call as `askPairs` asks it: about an item's article, by everything it sends. */
interface ArticleAsk extends AskedPerson {
  key: string;
  ask: ArticleYearAsk;
  revision: number;
  filed: readonly number[];
}

/** The calls about the articles read, and the items whose article was not. */
interface Asks {
  calls: ArticleAsk[];
  unread: Set<string>;
}

/** Read the articles and make the call about each, a batch at a time: only what is sent is kept of an article. */
async function asksOf(titles: ReadonlyMap<string, string>, door: Openings): Promise<Asks> {
  const calls: ArticleAsk[] = [];
  const unread = new Set<string>();
  for (const batch of chunk([...titles], ARTICLES_AT_ONCE)) {
    const read = await door([...new Set(batch.map(([, title]) => title))], true);
    for (const [item, title] of batch) {
      const lead = read.get(title);
      if (!lead) {
        // An edition that refuses a model names the article neither absent nor failed: nothing is known of it.
        if (!read.absent.has(title)) unread.add(item);
        continue;
      }
      const ask = articleYearAsk(title, lead.wikitext);
      if (ask) calls.push({ person: item, name: title, key: articleYearAskKey(ask), ask, revision: lead.revid, filed: yearsFiled(lead.wikitext) });
    }
  }
  return { calls, unread };
}

/** One call to Jev, and how it is kept. */
async function askOne({ person: item, name: title, key, ask, revision }: ArticleAsk, store: ArticleYearStore): Promise<Answered<KeptYear>> {
  const { answers, model, inputTokens } = await askJevChoices(ask.state, ask.questions);
  const answer = yearAnswer(answers.year);
  return {
    readings: [answer && { ...answer, revision }],
    inputTokens,
    keep: () => store.keep({ item, key, question: ARTICLE_YEAR_QUESTION_VERSION, model, title, revision, answer, inputTokens }),
  };
}

/** An answer, with the article it is of. */
export interface ReadYear extends KeptYear {
  title: string;
  /** The years the article's categories say it was finished in (`yearsFiled`). */
  filed: readonly number[];
}

/** What the articles say, by item; one whose article names no year is absent, as is one not read. */
export interface ArticleYearReadings {
  byItem: Map<string, ReadYear>;
  unread: Set<string>;
  why: ArticleYearsTally['why'];
}

/** Read the articles `titles` names, by item, and ask Jev what each says. */
export async function readArticleYears(
  titles: ReadonlyMap<string, string>, { door, store, ...options }: { door: Openings; store: ArticleYearStore } & AskOptions,
): Promise<ArticleYearReadings> {
  const { calls, unread } = await asksOf(titles, door);
  const stopped = () => (options.isCancelled?.() ? 'cancelled' as const : null);
  const noAnswerFromWikipedia = mayAskLive() ? 'articles' : 'requests';
  const noArticles = unread.size === 0 ? null : stopped() ?? noAnswerFromWikipedia;
  const { byPair, why } = await askPairs(calls, {
    keyOf: ({ key }) => key,
    kept: (items) => store.kept(items, ARTICLE_YEAR_QUESTION_VERSION, JEV_MODEL),
    ask: ([call]) => askOne(call, store),
  }, options);
  const byItem = new Map<string, ReadYear>();
  for (const { person: item, name: title, key, filed } of calls) {
    const reading = byPair.get(key);
    if (reading) byItem.set(item, { ...reading, title, filed });
    else unread.add(item);
  }
  const unanswered = unread.size > 0 ? stopped() ?? 'failed' : null;
  return { byItem, unread, why: why ?? noArticles ?? unanswered };
}

/** What a run brings to the step: its transport's options, its own door to Wikidata and where to say what it does. */
export interface ArticleYearsRun extends CategoryOptions {
  sparql: SparqlFn;
  onStep?: (message: string) => void;
}

/** What the articles of `items` say, or nothing where this deployment asks no Jev: the articles are then not fetched either. */
async function readings(items: readonly string[], { sparql, onStep, ...options }: ArticleYearsRun): Promise<ArticleYearReadings> {
  if (!jevConfigured()) return { byItem: new Map(), unread: new Set(items), why: 'not-configured' };
  const articles = await fetchWikipediaArticles(sparql, [...items]);
  const titles = new Map(items.flatMap((item) => {
    const title = articles.get(item)?.enwiki;
    return title ? [[item, title] as const] : [];
  }));
  onStep?.(`Reading when ${titles.size} places were finished in their Wikipedia articles...`);
  return withLiveRequestsOfItsOwn(ARTICLE_YEAR_REQUESTS, () => readArticleYears(titles, {
    door: wholeArticlesOfRun(options), store: databaseArticleYears, isCancelled: options.isCancelled,
    onAsked: (asked, of) => onStep?.(`Reading when places were finished in their Wikipedia articles: ${asked} of ${of} asked...`),
  }));
}

/** `readings`, and nothing read where it fails, or where a Cancel stops a request with an error. */
async function readingsOrNone(items: readonly string[], run: ArticleYearsRun): Promise<ArticleYearReadings> {
  try {
    return await readings(items, run);
  } catch (error) {
    const cancelled = run.isCancelled?.() ?? false;
    if (!cancelled) console.error('[article years] The articles could not be read:', error);
    return { byItem: new Map(), unread: new Set(items), why: cancelled ? 'cancelled' : 'step' };
  }
}

/** A place's view with what its article says: the year, nothing where it does not say or contradicts itself, or that it was not read. */
function viewRead(view: LifetimeView, item: string, { byItem, unread }: ArticleYearReadings): LifetimeView {
  if (unread.has(item)) return { ...view, articleUnread: true };
  const read = byItem.get(item);
  const said = read && yearFinished(read);
  if (!read || !said || contradicted(said, read.filed)) return view;
  return withArticleStart(view, { ...said, article: { url: articleUrl(read.title), revision: read.revision } }, latestDayOnEarth(new Date()));
}

/**
 * The places' views once their articles are read: of a built place alone
 * (`LifetimeView.built`), whose item `itemOf` names by the view's key.
 */
export async function withArticleYears(
  views: ReadonlyMap<string, LifetimeView>, itemOf: (key: string) => string | undefined, run: ArticleYearsRun,
): Promise<{ views: Map<string, LifetimeView>; tally: ArticleYearsTally | null }> {
  const built = [...views].flatMap(([key, view]) => {
    const item = view.built ? itemOf(key) : undefined;
    return item ? [[key, item] as const] : [];
  });
  const out = new Map(views);
  if (built.length === 0) return { views: out, tally: null };
  const read = await readingsOrNone([...new Set(built.map(([, item]) => item))], run);
  for (const [key, item] of built) out.set(key, viewRead(views.get(key)!, item, read));
  return { views: out, tally: { places: built.length, unread: built.filter(([, item]) => read.unread.has(item)).length, why: read.why } };
}
