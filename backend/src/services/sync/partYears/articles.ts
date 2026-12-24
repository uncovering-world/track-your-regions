/**
 * Which Wikipedia articles say when the parts of a World Heritage site joined
 * (#3562, ADR-0322), and their text.
 *
 * They are the site's own, those its Wikidata items have and the one the
 * catalogue holds of it, and one of each of its parts: the article on Ankarana
 * says it joined the site in 2023, where the site's own five still tell of the
 * one reserve of 1990. The parts of a long list are left to the site's own.
 */

import { articleEdition, editionHost } from '@tyr/shared/wikipedia';
import type { Openings } from '../places/articleOpenings.js';
import type { ArticleText } from './passages.js';
import type { ArticleName, ExtendedSite } from './sites.js';

/**
 * The editions in the order they are read, by how much each writes and is
 * read, and never by a site's country (#3340). Any other comes after them.
 */
const EDITIONS = [
  'enwiki', 'dewiki', 'frwiki', 'eswiki', 'itwiki', 'ruwiki', 'jawiki', 'ptwiki', 'zhwiki', 'plwiki', 'nlwiki', 'ukwiki',
  'cswiki', 'svwiki', 'arwiki', 'fawiki', 'trwiki', 'kowiki', 'cawiki', 'hewiki',
];
const rankOf = (wiki: string): number => (EDITIONS.includes(wiki) ? EDITIONS.indexOf(wiki) : EDITIONS.length);

/** The most articles read of a site's own. */
const SITE_ARTICLES = 5;
/** The longest list whose parts' own articles are read: with more, each would be sent too short to say anything. */
const PARTS_READ = 20;

/** The article's names in the order they are read, each once, with the one the address `url` names among them. */
function named(articles: readonly ArticleName[], url: string | null): ArticleName[] {
  const linked = articleEdition(url);
  const all = [...articles, ...(linked ? [{ wiki: linked.wiki, title: linked.title }] : [])];
  return [...new Map(all.map((article) => [articleKey(article), article])).values()]
    .sort((a, b) => rankOf(a.wiki) - rankOf(b.wiki) || a.wiki.localeCompare(b.wiki) || a.title.localeCompare(b.title));
}

/** The articles read of `site`: its own, and one of each of its parts. */
export function articlesToRead(site: ExtendedSite): { own: ArticleName[]; parts: ArticleName[] } {
  const own = named(site.articles, site.url).slice(0, SITE_ARTICLES);
  if (site.parts.length > PARTS_READ) return { own, parts: [] };
  const seen = new Set(own.map(articleKey));
  const ofParts = site.parts.flatMap((part) => named(part.articles, part.url).slice(0, 1)).filter((one) => !seen.has(articleKey(one)));
  return { own, parts: [...new Map(ofParts.map((one) => [articleKey(one), one])).values()] };
}

/** What an article is known by. */
export const articleKey = ({ wiki, title }: ArticleName): string => `${wiki}|${title}`;

/** The text of the articles asked for, by edition and title; null for one there is none of, and absent for one not read this run. */
export type ReadArticles = Map<string, ArticleText | null>;

/** Read `wanted` through the run's door, an edition at a time, so few asks read many. */
export async function readArticles(wanted: readonly ArticleName[], door: Openings): Promise<ReadArticles> {
  const byEdition = new Map<string, Set<string>>();
  for (const { wiki, title } of wanted) byEdition.set(wiki, (byEdition.get(wiki) ?? new Set()).add(title));
  const out: ReadArticles = new Map();
  for (const [wiki, titles] of byEdition) {
    const host = editionHost(wiki);
    const read = await door([...titles], true, host);
    for (const title of titles) {
      const lead = read.get(title);
      if (lead) out.set(articleKey({ wiki, title }), { wiki: host, title, revid: lead.revid, wikitext: lead.wikitext });
      // An edition that refuses a model, or has no such article, gives none; one not reached is read by the next run.
      else if (!read.failed.has(title)) out.set(articleKey({ wiki, title }), null);
    }
  }
  return out;
}
