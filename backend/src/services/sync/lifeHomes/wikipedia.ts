/**
 * What Famous people's houses asks Wikipedia (ADR-0293 decision 4), one request
 * at a time through the process's own door (`askWikipediaOnce`): twenty
 * openings an ask, one whole article an ask, the links of ten articles
 * together, and whether fifty were edited since. The text goes to a model, so an
 * edition whose robots.txt refuses model input is not read.
 *
 * What an answer leaves out is never read as nothing: the door refuses an answer
 * that carries an `error` (`maxlag`, a busy search), and a page or a text missing
 * from one that does not is absent here, so the next run asks for it again.
 */

import { z } from 'zod/v4';
import { editionHost } from '@tyr/shared/wikipedia';
import { pagesAnswerSchema, type PageOf } from '../../actionApiAnswer.js';
import { FURTHER_CHARS, OPENING_CHARS, sentText } from '../../jev/homeQuestion.js';
import { chunk } from '../wikidataQueries.js';
import {
  askedTitles, askWikipediaOnce, nextContinuation, pagesOf, type CategoryOptions,
} from '../wikipediaCategories.js';
import type { WaitBudget } from '../wikidataUtils.js';

/** The most openings the service answers at once. */
export const OPENINGS_AN_ASK = 20;
export const REVISIONS_AN_ASK = 50;
export const LINKED_ARTICLES_AN_ASK = 10;
export const ITEMS_AN_ASK = 50;
/** As many answers as one question of ten articles' links may take: 500 links each. */
const LINK_ASKS = 60;

/** A page as these questions answer it; what is not named here is not read. */
const articlesAnswerSchema = pagesAnswerSchema({
  extract: z.string().optional(),
  lastrevid: z.number().optional(),
  links: z.array(z.object({ title: z.string().optional() })).optional(),
  pageprops: z.object({ wikibase_item: z.string().optional() }).optional(),
  /** A title no page can have. */
  invalid: z.boolean().optional(),
});
type ArticlesAnswer = z.output<typeof articlesAnswerSchema>;
type ArticlePage = PageOf<ArticlesAnswer>;

/** An article's opening and the revision it is of; `revision` null where the edition holds no such page. */
export interface Opening { revision: number | null; opening: string }

export interface WikipediaDoor extends Pick<CategoryOptions, 'userAgent' | 'isCancelled' | 'onWait' | 'fetchImpl'> {
  budget: WaitBudget;
}

const BASE = { action: 'query', redirects: '1', format: 'json', formatversion: '2' };

const ask = (door: WikipediaDoor, wiki: string, params: Record<string, string>, what: string): Promise<ArticlesAnswer> =>
  askWikipediaOnce({ ...BASE, ...params },
    { ...door, modelInput: true, endpoint: `https://${editionHost(wiki)}.wikipedia.org/w/api.php` }, door.budget, what, articlesAnswerSchema);

/** Each asked title's page, followed through what the edition calls it and where it redirects. */
function pageByTitle(titles: readonly string[], answer: ArticlesAnswer): Map<string, ArticlePage> {
  const asked = askedTitles([...titles], answer);
  const pages = new Map<string, ArticlePage>();
  for (const page of pagesOf(answer)) {
    for (const title of asked.get(page.title ?? '') ?? []) pages.set(title, page);
  }
  return pages;
}

/** The revision a page is at, null where the edition holds none, undefined where the answer does not say. */
const revisionOf = (page: ArticlePage): number | null | undefined => (page.missing || page.invalid ? null : page.lastrevid);

/** The openings of at most twenty articles; a title the answer left out is absent. */
export async function readOpenings(door: WikipediaDoor, wiki: string, titles: readonly string[]): Promise<Map<string, Opening>> {
  const answer = await ask(door, wiki, {
    prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: 'max', titles: titles.join('|'),
  }, `the openings of ${titles.length} articles in ${wiki}`);
  return new Map([...pageByTitle(titles, answer)].flatMap(([title, page]): Array<[string, Opening]> => {
    const revision = revisionOf(page);
    if (revision === null) return [[title, { revision, opening: '' }]];
    return revision === undefined || page.extract === undefined ? [] : [[title, { revision, opening: sentText(page.extract, OPENING_CHARS) }]];
  }));
}

/** The first of one whole article, as much as is sent; an answer without it throws. */
export async function readFurther(door: WikipediaDoor, wiki: string, title: string): Promise<string> {
  const what = `the article ${title} in ${wiki}`;
  const answer = await ask(door, wiki, { prop: 'extracts', explaintext: '1', titles: title }, what);
  const page = pageByTitle([title], answer).get(title);
  if (page?.missing) return '';
  if (page?.extract === undefined) throw new Error(`Wikipedia answered without ${what}`);
  return sentText(page.extract, FURTHER_CHARS);
}

/** Which revision each article is at now; null where the page is gone, and absent where the answer left it out. */
export async function readRevisions(door: WikipediaDoor, wiki: string, titles: readonly string[]): Promise<Map<string, number | null>> {
  const revisions = new Map<string, number | null>();
  for (const batch of chunk([...titles], REVISIONS_AN_ASK)) {
    const answer = await ask(door, wiki, { prop: 'info', titles: batch.join('|') }, `the revisions of ${batch.length} articles in ${wiki}`);
    for (const [title, page] of pageByTitle(batch, answer)) {
      const revision = revisionOf(page);
      if (revision !== undefined) revisions.set(title, revision);
    }
  }
  return revisions;
}

/** The articles each of at most ten articles links; one the answers left out is absent. */
export async function readLinks(door: WikipediaDoor, wiki: string, titles: readonly string[]): Promise<Map<string, string[]>> {
  const what = `the links of ${titles.length} articles in ${wiki}`;
  const links = new Map<string, string[]>();
  let more: Record<string, string> | undefined = {};
  let asks = 0;
  while (more) {
    asks += 1;
    const answer: ArticlesAnswer = await ask(door, wiki, { prop: 'links', plnamespace: '0', pllimit: 'max', titles: titles.join('|'), ...more }, what);
    for (const [title, page] of pageByTitle(titles, answer)) {
      links.set(title, [...(links.get(title) ?? []), ...(page.links ?? []).flatMap(link => (link.title ? [link.title] : []))]);
    }
    more = nextContinuation(answer, asks, what, LINK_ASKS);
  }
  return links;
}

/** The item each title is about, its redirects followed: null where it is about none, absent where the answer left it out. */
export async function readItems(door: WikipediaDoor, wiki: string, titles: readonly string[]): Promise<Map<string, string | null>> {
  const items = new Map<string, string | null>();
  for (const batch of chunk([...titles], ITEMS_AN_ASK)) {
    const answer = await ask(door, wiki, { prop: 'pageprops', ppprop: 'wikibase_item', titles: batch.join('|') },
      `the items of ${batch.length} linked articles in ${wiki}`);
    for (const [title, page] of pageByTitle(batch, answer)) items.set(title, page.pageprops?.wikibase_item ?? null);
  }
  return items;
}
