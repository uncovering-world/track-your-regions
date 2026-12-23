/**
 * Which item an article is about, answered from the copies kept here (#3439):
 * an article the local Wikidata subset holds as an item's (`wikidata_sitelinks`),
 * or one that redirects to such an article (`wikipedia_redirects`).
 *
 * A title it does not answer is no article, one of no item, or one of an item
 * the subset does not keep. The third is a gap for a caller that may need any
 * item (`places/articleItems.ts`) and none for the site pool, which reads only
 * items the subset keeps: of the 1,360 articles OpenStreetMap's digs named on
 * 2026-12-23 it answered 1,212, and the other 148 are lists of monuments,
 * misspelt titles and places with no coordinate.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { WikidataSitelinksRow } from '../../../db/schema.generated.js';
import { wikiOfLanguage } from '../../wikipediaEditionNames.js';
import { articleOf } from '../wikipediaArticles.js';

/** Every `lang:Title` tag the copies answer, with its item: tag → QID. */
export async function subsetArticleItems(tags: Iterable<string>): Promise<Map<string, string>> {
  const asked = [...new Set(tags)].flatMap((tag) => {
    const article = articleOf(tag);
    if (!article) return [];
    // Spelt as the wiki spells a title: spaces, and a capital first. As tagged
    // too, since a wiki keeps a Georgian letter that JavaScript has a capital of.
    const title = article.title.replace(/_/g, ' ');
    const site = wikiOfLanguage(article.lang);
    return [...new Set([title, title.charAt(0).toUpperCase() + title.slice(1)])].map((spelt) => ({ tag, site, title: spelt }));
  });
  if (!asked.length) return new Map();
  const { rows } = await pool.query<{ tag: string; item: WikidataSitelinksRow['id'] }>(
    `WITH asked AS (SELECT * FROM unnest($1::text[], $2::text[], $3::text[]) AS a(tag, site, title))
     SELECT a.tag, l.id AS item
       FROM asked a JOIN wikidata_sitelinks l ON l.site = a.site AND l.title = a.title
     UNION ALL
     SELECT a.tag, l.id
       FROM asked a
       JOIN wikipedia_redirects r ON r.site = a.site AND r.title = a.title
       JOIN wikidata_sitelinks l ON l.site = r.site AND l.title = r.target
      WHERE NOT EXISTS (SELECT 1 FROM wikidata_sitelinks own WHERE own.site = a.site AND own.title = a.title)`,
    [asked.map((a) => a.tag), asked.map((a) => a.site), asked.map((a) => a.title)],
  );
  return new Map(rows.map(({ tag, item }) => [tag, item]));
}
