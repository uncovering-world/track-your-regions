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
 * 2. the article in a language of the country of the museum that holds it
 *    (`fetchCountryLanguages`, the rule a place's own-language lead reads,
 *    ADR-0208), country by country and language by language;
 * 3. the article its readers read most over the readership year
 *    (`editionViews`), and among articles read alike the one in the edition
 *    with the most readers (the year's counted editions, most read first),
 *    then by site; with no year built, the site decides.
 *
 * A work with no article keeps none, and no link is shown for it. The
 * address carries its edition (`de.wikipedia.org`), which is the language the
 * link is labelled with, so nothing beside the address is stored. The
 * reader's own languages come ahead of all of this at the click: that is the
 * screen's, through `wikipedia_editions` (#2209), since it is the reader's
 * and not the work's.
 */

import { editionViews, readershipYear } from '../../dumps/readership/workReadership.js';
import { editionHost, wikiOfLanguage } from '../../wikipediaEditionNames.js';
import { fetchCountryLanguages } from '../places/ownLanguage.js';
import { articleUrl } from '../subset/values.js';
import type { ProcessedContent } from '../types.js';
import { fetchWikipediaArticles, unique, type QueryRunner } from '../wikidataQueries.js';

const ENGLISH = 'enwiki';

/** A Wikipedia host as an edition's code spells it (`de`, `be-tarask`): a site that makes no such host is never linked. */
const EDITION_HOST = /^[a-z][a-z-]{1,15}$/;

/** What the choice among a work's articles reads beyond the articles themselves. */
export interface EditionChoice {
  /** The languages of the museum's countries, first first: `['de']` for a museum in Germany. */
  languages: readonly string[];
  /** The year's views of the work's article in each edition (`dewiki` → views). */
  views: ReadonlyMap<string, number>;
  /** The editions the readership year counts, the most read first. */
  editions: readonly string[];
}

/** The site of the article a work links, out of its articles by site, or null where it has none. */
export function chosenEdition(articles: Readonly<Record<string, string>>, { languages, views, editions }: EditionChoice): string | null {
  const sites = Object.keys(articles).filter((site) => articles[site] && EDITION_HOST.test(editionHost(site)));
  if (sites.includes(ENGLISH)) return ENGLISH;
  for (const language of languages) {
    const wiki = wikiOfLanguage(language);
    if (sites.includes(wiki)) return wiki;
  }
  const rank = (site: string) => (editions.includes(site) ? editions.indexOf(site) : editions.length);
  return sites.sort((a, b) => (views.get(b) ?? 0) - (views.get(a) ?? 0) || rank(a) - rank(b) || a.localeCompare(b))[0] ?? null;
}

/** The works a run writes, by the place that holds them. */
export interface HeldWorks {
  /** The museum's, the church's or the site's Wikidata item. */
  place: string;
  works: readonly ProcessedContent[];
}

/** What a work with articles and no English one is chosen by beyond them: its museum's languages and its readers. */
interface Beyond {
  languages: Map<string, string[]>;
  views: Map<string, Map<string, number>>;
  editions: string[];
}

/** The languages of the places that hold `unsettled` works, and the year's readers of those works. */
async function readBeyond(run: QueryRunner, unsettled: string[], placeOf: ReadonlyMap<string, string>): Promise<Beyond> {
  if (!unsettled.length) return { languages: new Map(), views: new Map(), editions: [] };
  await run.step();
  const languages = await fetchCountryLanguages(run.sparql, unique(unsettled.map((qid) => placeOf.get(qid)!)));
  const year = await readershipYear();
  return year
    ? { languages, views: await editionViews(year, unsettled), editions: year.editions }
    : { languages, views: new Map(), editions: [] };
}

/**
 * Sets every work's `wikipediaUrl` to the article it links, `null` where it
 * has none. Asked of the contents of the admitted places once those are
 * settled, so of the works a card will show, the objects the venue-side read
 * brought (#890) included, and of nothing else in the pool. A work two
 * museums hold is read in the language of the first.
 */
export async function withArticles(run: QueryRunner, held: readonly HeldWorks[]): Promise<void> {
  const placeOf = new Map<string, string>();
  for (const { place, works } of held) {
    for (const work of works) if (!placeOf.has(work.externalId)) placeOf.set(work.externalId, place);
  }
  const qids = [...placeOf.keys()];
  if (!qids.length) return;
  run.phase(`Reading the Wikipedia articles of ${qids.length} works...`);
  const articles = await fetchWikipediaArticles(run.sparql, qids, run.step);

  // Only a work with articles and no English one asks its museum's language and its readers.
  const unsettled = qids.filter((qid) => {
    const sites = articles.get(qid);
    return sites !== undefined && !sites[ENGLISH];
  });
  const { languages, views, editions } = await readBeyond(run, unsettled, placeOf);

  for (const work of held.flatMap(({ works }) => works)) {
    const sites = articles.get(work.externalId) ?? {};
    const site = chosenEdition(sites, {
      languages: languages.get(placeOf.get(work.externalId)!) ?? [],
      views: views.get(work.externalId) ?? new Map(),
      editions,
    });
    work.wikipediaUrl = site ? articleUrl(sites[site], editionHost(site)) : null;
  }
}
