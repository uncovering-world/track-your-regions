/**
 * The addresses of a place's official website in its several languages
 * (`experience_websites`, #1799, ADR-0225): the Mauritshuis in Dutch and in
 * English. The table's one writer, and the SQL its readers ask it by.
 *
 * What a place shows is `metadata.website` alone, which its records give it
 * (ADR-0329). These rows never change it: they say in which other languages
 * the same website stands, and the web opens the reader's.
 */

import type { PoolClient } from 'pg';
import type { ExperienceWebsitesRow } from './schema.generated.js';

/** One address of a place's website, with the languages it is in. */
export type PlaceWebsite = Pick<ExperienceWebsitesRow, 'experience_id' | 'url' | 'languages' | 'ordinal'>;

/** Holds the table for a replacement: another run's waits, and readers read on. */
export async function lockWebsites(client: Pick<PoolClient, 'query'>): Promise<void> {
  await client.query('LOCK TABLE experience_websites IN SHARE ROW EXCLUSIVE MODE');
}

/** Replaces every row by `websites`, in the caller's transaction, which holds the lock (`lockWebsites`). */
export async function replaceWebsites(client: Pick<PoolClient, 'query'>, websites: readonly PlaceWebsite[]): Promise<void> {
  await client.query('DELETE FROM experience_websites');
  // As JSON: unnest() takes no list of lists of different lengths.
  await client.query(
    `INSERT INTO experience_websites (experience_id, url, ordinal, languages)
     SELECT w.experience_id, w.url, w.ordinal, w.languages
       FROM jsonb_to_recordset($1::jsonb) AS w(experience_id integer, url text, ordinal smallint, languages varchar(16)[])
       -- a place deleted since it was read has no website to keep
       JOIN experiences e ON e.id = w.experience_id`,
    [JSON.stringify(websites)],
  );
}

/**
 * The addresses the website of the place `e` stands at, each with its
 * languages, in the item's order; null where none are kept, and where the
 * place shows a website that is not among them: one a curator wrote, or one a
 * run brought since the rows were kept.
 */
export function websitesSql(e: string): string {
  return `(SELECT json_agg(json_build_object('url', w.url, 'languages', w.languages) ORDER BY w.ordinal)
             FROM experience_websites w
            WHERE w.experience_id = ${e}.id
              AND EXISTS (SELECT 1 FROM experience_websites shown
                           WHERE shown.experience_id = ${e}.id AND shown.url = ${e}.metadata ->> 'website'))`;
}
