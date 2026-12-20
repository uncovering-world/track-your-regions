/**
 * Every Wikipedia edition's article about the items the catalogue links
 * (#2209), kept where a reader route may read it.
 *
 * A place, a part or a work links one article, in whichever edition it was
 * stored in (`metadata.wikipediaUrl`, `treasures.wikipedia_url`): English
 * where the item has one, else another (#2717, #1964). The item behind it is
 * written about in about 27 editions: the Altes Museum's in 44, Russian,
 * German and Greek among them. Those editions are in the local Wikidata
 * subset's sitelinks, which no reader or curator route reads (ADR-0124), so
 * the end of every real run copies them into the serving table
 * `wikipedia_editions`.
 *
 * The item is found by the article the catalogue shows, by its edition
 * (`articleEdition`) and title, never by the id a source knows the place by: a
 * place shows the article of the item a curator or a rule chose for it
 * (#1963, #1964, ADR-0094), and the languages a reader switches among are
 * that article's. A title the subset does not hold leaves its link as it is.
 * Beside them, the items a place is known by are kept whatever article it
 * links: the item each kind knows a place by (`source_records.external_id`),
 * so a curator reads a place's languages on its admission card (#2179), and
 * the items a World Heritage site's record and a part's record resolve to
 * (`source_records.wikidata_items`), so the editions of a site or a part with
 * no English article are read by its item (#1964): Ephesus's site item links
 * a Turkish article alone. A reader's article is found by its title, so these
 * add no language a reader switches among.
 *
 * The table is replaced whole in one transaction: a run cannot tell which
 * items another source's runs gave or took away a link since the last one, and
 * the subset is rebuilt between runs anyway. Two runs of different sources may
 * end together, so a refresh locks the table against the other writer first
 * and reads what the catalogue links under the lock: the second waits, then
 * replaces what the first wrote with what is linked by then, and readers read
 * on. A subset that is not there, or holds no sitelinks yet, leaves the table
 * as it is; any other failure reaches the run's log.
 */

import type { PoolClient } from 'pg';
import { articleEdition } from '@tyr/shared/wikipedia';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { NOT_WIKIPEDIA } from './subset/kit.js';

/**
 * Every article a place, a part or a work links, in whichever edition, as the
 * sites and titles of the subset's sitelinks (`enwiki`, `trwiki`): what the
 * editions are kept for. An address that is no Wikipedia article is passed by.
 */
async function linkedArticles(client: PoolClient): Promise<{ sites: string[]; titles: string[] }> {
  const result = await client.query<{ url: string }>(
    `SELECT metadata->>'wikipediaUrl' AS url FROM experiences WHERE metadata->>'wikipediaUrl' IS NOT NULL
     UNION
     SELECT wikipedia_url FROM treasures WHERE wikipedia_url IS NOT NULL`,
  );
  const linked = new Map<string, { site: string; title: string }>();
  for (const { url } of result.rows) {
    const article = articleEdition(url);
    if (!article) continue;
    linked.set(`${article.wiki}|${article.title}`, { site: article.wiki, title: article.title });
  }
  return { sites: [...linked.values()].map((a) => a.site), titles: [...linked.values()].map((a) => a.title) };
}

/**
 * Copies the editions of every item whose article the catalogue links, and of
 * the items a place is known by, from the subset into `wikipedia_editions`,
 * replacing what it held. Answers how many items and editions it kept, or null
 * where the subset holds no sitelinks and nothing was replaced.
 */
export async function refreshWikipediaEditions(): Promise<{ items: number; editions: number } | null> {
  // Only a subset that is not there is "not ready"; any other failure of the
  // question is the run's to log, never read as an empty subset.
  const table = await pool.query<{ present: boolean }>(
    `SELECT to_regclass('workbench.wikidata_sitelinks') IS NOT NULL AS present`,
  );
  if (!table.rows[0]?.present) return null;
  const built = await pool.query<{ built: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM wikidata_sitelinks WHERE site = 'enwiki') AS built`,
  );
  if (!built.rows[0]?.built) return null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE wikipedia_editions IN SHARE ROW EXCLUSIVE MODE');
    // Read under the lock: a refresh that waited for another's must keep what
    // the catalogue links now, not what it linked before the wait.
    const { sites, titles } = await linkedArticles(client);
    await client.query('DELETE FROM wikipedia_editions');
    const kept = await client.query<{ items: number; editions: number }>(
      `WITH items AS (
         SELECT s.id FROM unnest($3::text[], $1::text[]) AS a(site, title)
           JOIN wikidata_sitelinks s ON s.site = a.site AND s.title = a.title
         UNION
         -- the item each kind knows a place by, whatever article it links: a curator
         -- reads its languages on the admission card, a place with no English one too
         SELECT m.external_id FROM ${MEMBERSHIPS} m WHERE m.kind_id IS NOT NULL AND m.external_id ~ '^Q[1-9][0-9]*$'
         UNION
         -- the items a World Heritage site's record and a part's record resolve to, the
         -- only records that hold any: a site or a part with no English article is read by them
         SELECT unnest(r.wikidata_items) FROM ${MEMBERSHIPS} r WHERE r.wikidata_items IS NOT NULL
       ), written AS (
         INSERT INTO wikipedia_editions (item, wiki, title)
         SELECT l.id, l.site, l.title FROM wikidata_sitelinks l JOIN items ON items.id = l.id
          WHERE l.site LIKE '%wiki' AND l.site <> ALL($2::text[])
         RETURNING item
       )
       SELECT count(DISTINCT item)::int AS items, count(*)::int AS editions FROM written`,
      [titles, NOT_WIKIPEDIA, sites],
    );
    await client.query('COMMIT');
    return kept.rows[0];
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
