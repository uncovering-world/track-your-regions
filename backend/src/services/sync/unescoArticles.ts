/**
 * The article in another language a World Heritage site or one of its parts
 * stores where its item has no English one (#1964).
 *
 * The run reads each item's English article live, with its picture
 * (`fetchWorldHeritageFacts`), and a site whose own item has none takes an
 * English stand-in where a widely known carrier of its number has one
 * (`factsForSite`): Venice for "Venice and its Lagoon". Only an item left with
 * neither asks the chooser every place asks (`otherLanguageArticles`,
 * `articleChoice.ts`), out of its articles in the local subset and with what
 * its place holds, so a site or a part known to a Wikidata kind as well is
 * given the article that kind's run gives it, and no view of the place
 * contradicts the other (`contestedFields`). Ephesus's own item links one
 * article, in Turkish, and the site takes it; the English "Ephesus" is about
 * the ancient city, one of its parts. Nothing is asked of an outside service.
 */

import { partRecordSql, sourcePlacesSql, WORLD_HERITAGE_SOURCE_ID } from '../../db/membership.js';
import { pool } from '../../db/index.js';
import { heldArticles, otherLanguageArticles } from './articleChoice.js';
import { heldSubset } from '../dumps/wikidata/subsetTables.js';
import { itemsWithoutArticle, type WorldHeritageIndex } from './unescoWikidata.js';

/**
 * The article each of `sites` holds on its place, by site, where it holds one.
 * A serial site's own item identifies no place (`place_identifiers`), so its
 * holding is read through its World Heritage record rather than by its item.
 */
async function siteHoldings(sites: string[]): Promise<Map<string, string>> {
  if (!sites.length) return new Map();
  const { rows } = await pool.query<{ site: string; article: string }>(
    `SELECT sm.external_id AS site, e.metadata ->> 'wikipediaUrl' AS article
       FROM ${sourcePlacesSql('e', 'sm')}
      WHERE sm.source_id = $1 AND sm.external_id = ANY($2::text[])
        AND NULLIF(e.metadata ->> 'wikipediaUrl', '') IS NOT NULL`,
    [WORLD_HERITAGE_SOURCE_ID, sites],
  );
  return new Map(rows.map((row) => [row.site, row.article]));
}

/**
 * The article a part holds, by the item its component record names. Two parts
 * that carry one item identify no place by it (`place_identifiers`), so a
 * part's holding is read through its record rather than by its item.
 */
async function partHoldings(items: string[]): Promise<Map<string, string>> {
  if (!items.length) return new Map();
  const { rows } = await pool.query<{ item: string; article: string }>(
    `SELECT DISTINCT ON (item) item, part.metadata ->> 'wikipediaUrl' AS article
       FROM source_records rec
       CROSS JOIN LATERAL unnest(rec.wikidata_items) AS item
       JOIN experiences part ON part.id = rec.experience_id
      WHERE ${partRecordSql('rec')} AND rec.missing_since IS NULL AND item = ANY($1::text[])
        AND NULLIF(part.metadata ->> 'wikipediaUrl', '') IS NOT NULL
      ORDER BY item, rec.id`,
    [items],
  );
  return new Map(rows.map((row) => [row.item, row.article]));
}

/**
 * The index with the article in another language the chooser keeps for each
 * of its items that has no English one (`otherArticles`): the own item of
 * each of `sites` left with no English article and no stand-in, and every
 * component's. A site's item keeps what its site holds; a part's, what its
 * part holds, read through its record. Where no subset is held, the articles
 * kept are held, not read (`otherArticlesUnread`), and name no reading.
 */
export async function withOtherArticles(
  index: WorldHeritageIndex,
  sites: ReadonlyArray<{ site: string; name?: string | null }>,
): Promise<WorldHeritageIndex> {
  const { bySite, components } = itemsWithoutArticle(index, sites);
  const siteOf = new Map([...bySite].map(([site, item]) => [item, site]));
  const otherArticles = await otherLanguageArticles([...siteOf.keys(), ...components], async (items) => {
    const [byItem, held, ofParts] = await Promise.all([
      heldArticles(items),
      siteHoldings(items.flatMap((item) => siteOf.get(item) ?? [])),
      partHoldings(items.filter((item) => !siteOf.has(item))),
    ]);
    for (const item of items) {
      const site = siteOf.get(item);
      const article = site === undefined ? ofParts.get(item) : held.get(site);
      if (article) byItem.set(item, article);
    }
    return byItem;
  });
  const subset = await heldSubset();
  return {
    ...index, otherArticles, ...(subset ? { otherArticlesReadAt: subset.dumpDate } : { otherArticlesUnread: true }),
  };
}
