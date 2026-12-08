/**
 * The Wikipedia article a work links (#2717), chosen by the run and stored on
 * the work (`treasures.wikipedia_url`), so the arrival table and the works
 * list read one answer and never a blind redirect.
 *
 * A work with no English article is normal: a regional museum's altarpiece is
 * written up in its own language. So the run reads every article the work has
 * (its sitelinks, from the local subset or, on a live run, the query service)
 * and keeps one, in this order:
 *
 * 1. the English article, where there is one;
 * 2. else the article its readers read most over the readership year
 *    (`editionViews`), and among articles read alike the one in the edition
 *    with the most readers (the year's counted editions, most read first),
 *    then by site; with no year built, the site decides.
 *
 * The museum's country is not read: the language a place's public reads is
 * its region's (#1905, #809), not one fact of a country, and a country picks
 * Spanish in Barcelona, Italian in Bolzano and Russian in Kazan (#2736). The
 * region's reader languages come between the two once #809 gives them.
 *
 * A work with no article keeps none, and no link is shown for it. The
 * address carries its edition (`de.wikipedia.org`), which is the language the
 * link is labelled with, so nothing beside the address is stored. The
 * reader's own languages come ahead of all of this at the click: that is the
 * screen's, through `wikipedia_editions` (#2209), since it is the reader's
 * and not the work's.
 */

import { editionViews, readershipYear } from '../../dumps/readership/workReadership.js';
import { editionHost } from '../../wikipediaEditionNames.js';
import { articleUrl } from '../subset/values.js';
import type { ProcessedContent } from '../types.js';
import { fetchWikipediaArticles, unique, type QueryRunner } from '../wikidataQueries.js';

const ENGLISH = 'enwiki';

/** A Wikipedia host as an edition's code spells it (`de`, `be-tarask`): a site that makes no such host is never linked. */
const EDITION_HOST = /^[a-z][a-z-]{1,15}$/;

/** What the choice among a work's articles reads beyond the articles themselves. */
export interface EditionChoice {
  /** The year's views of the work's article in each edition (`dewiki` → views). */
  views: ReadonlyMap<string, number>;
  /** The editions the readership year counts, the most read first. */
  editions: readonly string[];
}

/** The site of the article a work links, out of its articles by site, or null where it has none. */
export function chosenEdition(articles: Readonly<Record<string, string>>, { views, editions }: EditionChoice): string | null {
  const sites = Object.keys(articles).filter((site) => articles[site] && EDITION_HOST.test(editionHost(site)));
  if (sites.includes(ENGLISH)) return ENGLISH;
  const rank = (site: string) => (editions.includes(site) ? editions.indexOf(site) : editions.length);
  return sites.sort((a, b) => (views.get(b) ?? 0) - (views.get(a) ?? 0) || rank(a) - rank(b) || a.localeCompare(b))[0] ?? null;
}

/** What a work with articles and no English one is chosen by beyond them: its readers. */
interface Beyond {
  views: Map<string, Map<string, number>>;
  editions: string[];
}

/** The year's readers of the `unsettled` works. */
async function readBeyond(unsettled: string[]): Promise<Beyond> {
  if (!unsettled.length) return { views: new Map(), editions: [] };
  const year = await readershipYear();
  return year ? { views: await editionViews(year, unsettled), editions: year.editions } : { views: new Map(), editions: [] };
}

/**
 * Sets every work's `wikipediaUrl` to the article it links, `null` where it
 * has none. Asked of the contents of the admitted places once those are
 * settled, so of the works a card will show, the objects the venue-side read
 * brought (#890) included, and of nothing else in the pool.
 */
export async function withArticles(run: QueryRunner, works: readonly ProcessedContent[]): Promise<void> {
  const qids = unique(works.map((work) => work.externalId));
  if (!qids.length) return;
  run.phase(`Reading the Wikipedia articles of ${qids.length} works...`);
  const articles = await fetchWikipediaArticles(run.sparql, qids, run.step);

  // Only a work with articles and no English one asks its readers.
  const unsettled = qids.filter((qid) => {
    const sites = articles.get(qid);
    return sites !== undefined && !sites[ENGLISH];
  });
  const { views, editions } = await readBeyond(unsettled);

  for (const work of works) {
    const sites = articles.get(work.externalId) ?? {};
    const site = chosenEdition(sites, {
      views: views.get(work.externalId) ?? new Map(),
      editions,
    });
    work.wikipediaUrl = site ? articleUrl(sites[site], editionHost(site)) : null;
  }
}
