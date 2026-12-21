/**
 * Which Wikipedia article a place or a work stores (#1964, #2717, #2736): one
 * chooser, read by the works' runs (`museum/workArticles.ts`), by the places'
 * (`withPlaceArticles`) and by World Heritage sites and their parts
 * (`otherLanguageArticles`), so none of them picks by a different rule.
 *
 * An item with no English article is normal: a regional museum's altarpiece,
 * a parish church or a square is written up in its own language. So the run
 * reads every article the item has (its sitelinks, from the local subset or,
 * on a live run, the query service) and keeps one, in this order:
 *
 * 1. the item's English article, where there is one;
 * 2. an English stand-in the place's source reads for it from another item,
 *    where the caller has one;
 * 3. the article the place holds, while the item still links one in its
 *    edition: what a run chose is not swapped for another language because a
 *    month's readers moved;
 * 4. else the article its readers read most over the readership year
 *    (`editionViews`), and among articles read alike the one in the edition
 *    with the most readers (the year's counted editions, most read first),
 *    then by site; with no year built, the site decides for a work, which is
 *    chosen anew every run, while a place whose item links several stores
 *    none of them until a year is built, since the third step would keep a
 *    pick the site made; an item's only article is no pick, and is taken.
 *
 * The country of the place is not read: the language a place's public reads is
 * its region's (#1905, #809), not one fact of a country, and a country picks
 * Spanish in Barcelona, Italian in Bolzano and Russian in Kazan (#2736). No
 * article's size is read.
 *
 * An item with no article keeps none. The address carries its edition
 * (`de.wikipedia.org`), which is the language the link is labelled with, so
 * nothing beside the address is stored. The reader's own languages come ahead
 * of all of this at the click: that is the screen's, through
 * `wikipedia_editions` (#2209), since it is the reader's and not the item's.
 */

import { articleEdition, editionHost } from '@tyr/shared/wikipedia';
import { pool } from '../../db/index.js';
import { editionViews, readershipYear } from '../dumps/readership/workReadership.js';
import { heldSubset } from '../dumps/wikidata/subsetTables.js';
import { subsetRunner } from './subset/reader.js';
import { articleUrl } from './subset/values.js';
import { fetchWikipediaArticles, unique, type QueryRunner } from './wikidataQueries.js';

const ENGLISH = 'enwiki';

/** A Wikipedia host as an edition's code spells it (`de`, `be-tarask`): a site that makes no such host is never linked. */
const EDITION_HOST = /^[a-z][a-z-]{1,15}$/;

/** What the choice among an item's articles reads beyond the articles themselves. */
export interface EditionChoice {
  /** The year's views of the item's article in each edition (`dewiki` → views). */
  views: ReadonlyMap<string, number>;
  /** The editions the readership year counts, the most read first. */
  editions: readonly string[];
}

/** What a place's choice reads beyond its item's readers. */
export interface ArticleChoice extends EditionChoice {
  /** The address of the article the place holds, kept while the item has no English article and still links one in its edition. */
  held?: string | null;
  /** The address of an English article of another item the place's source reads for it, taken ahead of the item's own articles in other languages. */
  standIn?: string | null;
  /** A place's choice: with no readership year built it keeps a held article and takes an item's only one, but no pick among several, since the held one is kept from then on. */
  waitForReaders?: boolean;
}

/** The sites of an item's articles that a link can be made to. */
const editionsOf = (articles: Readonly<Record<string, string>>): string[] =>
  Object.keys(articles).filter((site) => articles[site] && EDITION_HOST.test(editionHost(site)));

/** The site of the article an item links by English first, then by its readers, out of its articles by site, or null where it has none. */
export function chosenEdition(articles: Readonly<Record<string, string>>, { views, editions }: EditionChoice): string | null {
  const sites = editionsOf(articles);
  if (sites.includes(ENGLISH)) return ENGLISH;
  const rank = (site: string) => (editions.includes(site) ? editions.indexOf(site) : editions.length);
  return sites.sort((a, b) => (views.get(b) ?? 0) - (views.get(a) ?? 0) || rank(a) - rank(b) || a.localeCompare(b))[0] ?? null;
}

/**
 * The address of the article an item's place or work stores, out of the
 * item's articles by site, or null where it has none and nothing stands in.
 * A held article in an edition the item still links keeps that edition, under
 * the title the item links today, so a renamed article is followed.
 */
export function chosenArticle(articles: Readonly<Record<string, string>>, choice: ArticleChoice): string | null {
  if (articles[ENGLISH]) return articleUrl(articles[ENGLISH]);
  if (choice.standIn) return choice.standIn;
  const held = articleEdition(choice.held)?.wiki;
  if (held && articles[held]) return articleUrl(articles[held], editionHost(held));
  const site = chosenEdition(articles, choice);
  if (!site || (choice.waitForReaders && !choice.editions.length && editionsOf(articles).length > 1)) return null;
  return articleUrl(articles[site], editionHost(site));
}

/** The year's readers of `items`, by item and site, and the editions the year counts. */
async function readersOf(items: string[]): Promise<{ views: Map<string, Map<string, number>>; editions: string[] }> {
  if (!items.length) return { views: new Map(), editions: [] };
  const year = await readershipYear();
  return year ? { views: await editionViews(year, items), editions: year.editions } : { views: new Map(), editions: [] };
}

/**
 * The address of the article each item stores, by item, null where it has
 * none. Only an item with articles and no English one asks its readers, and
 * `heldOf` what its place holds; a place's choice (`places`) waits for a
 * readership year before it takes a new article in another language.
 */
export async function chosenArticles(
  run: QueryRunner,
  qids: readonly string[],
  places?: { heldOf: (items: string[]) => Promise<ReadonlyMap<string, string>> },
): Promise<Map<string, string | null>> {
  const asked = unique([...qids]);
  if (!asked.length) return new Map();
  const articles = await fetchWikipediaArticles(run.sparql, asked, run.step);
  const unsettled = asked.filter((qid) => {
    const sites = articles.get(qid);
    return sites !== undefined && !sites[ENGLISH];
  });
  const [{ views, editions }, held] = unsettled.length
    ? await Promise.all([readersOf(unsettled), places ? places.heldOf(unsettled) : new Map<string, string>()])
    : [{ views: new Map<string, Map<string, number>>(), editions: [] }, new Map<string, string>()];
  return new Map(asked.map((qid) => [qid, chosenArticle(articles.get(qid) ?? {}, {
    views: views.get(qid) ?? new Map(), editions, held: held.get(qid) ?? null, waitForReaders: places !== undefined,
  })]));
}

/**
 * The article the place each item identifies holds, by item, where it holds
 * one: what the third step keeps. A serial World Heritage site's own item
 * identifies no place, so its run reads the site's holding by the site
 * (`unescoArticles.ts`).
 */
export async function heldArticles(items: string[]): Promise<Map<string, string>> {
  const { rows } = await pool.query<{ item: string; article: string }>(
    `SELECT pi.value AS item, e.metadata ->> 'wikipediaUrl' AS article
       FROM place_identifiers pi
       JOIN experiences e ON e.id = pi.experience_id
      WHERE pi.scheme = 'wikidata' AND pi.identifies AND pi.value = ANY($1::text[])
        AND NULLIF(e.metadata ->> 'wikipediaUrl', '') IS NOT NULL`,
    [items],
  );
  return new Map(rows.map((row) => [row.item, row.article]));
}

/**
 * The article each item with no English one stores, by item, chosen out of
 * its articles in the local subset with what its place holds: asked by a
 * reader of the English article alone, the World Heritage run
 * (`unescoArticles.ts`) and a curator's read of a part's item (`contentsOf`),
 * so a site, a part and a place of a Wikidata kind choose alike. Where no
 * subset is held, empty tables would read as items with no article: an item
 * then keeps the article in another language its place holds, unread, and
 * takes no new one.
 */
export async function otherLanguageArticles(
  items: readonly string[],
  heldOf: (items: string[]) => Promise<ReadonlyMap<string, string>> = heldArticles,
): Promise<Map<string, string | null>> {
  const asked = unique([...items]);
  if (!asked.length) return new Map();
  if (await heldSubset()) return chosenArticles(subsetRunner(), asked, { heldOf });
  const held = await heldOf(asked);
  return new Map(asked.map((item) => {
    const article = held.get(item) ?? null;
    return [item, article && articleEdition(article)?.wiki !== ENGLISH ? article : null];
  }));
}

/**
 * Gives every place whose source read no English article for its item the
 * article `chosenArticle` keeps of the item's others, as `articleUrl`, the
 * address its writer stores (`metadata.wikipediaUrl`); null where the item has
 * none. A place with an English article is left as read. Called by a place
 * run once its places are settled and every step that reads their English
 * article (a category, a lead, a museum's collection) has read it.
 */
export async function withPlaceArticles<T extends { articleUrl: string | null }>(
  run: QueryRunner,
  places: readonly T[],
  itemOf: (place: T) => string,
): Promise<void> {
  const without = places.filter((place) => !place.articleUrl);
  if (!without.length) return;
  run.phase(`Reading the Wikipedia articles of ${without.length} places with no English one...`);
  const chosen = await chosenArticles(run, without.map(itemOf), { heldOf: heldArticles });
  for (const place of without) place.articleUrl = chosen.get(itemOf(place)) ?? null;
}
