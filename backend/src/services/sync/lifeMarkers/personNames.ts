/**
 * The full names a listed person is written by in the title of a photo
 * (ADR-0294): the list's own, Wikidata's labels in the languages its copy keeps
 * and the titles of their Wikipedia articles. Commons files Henry IV of France
 * under "Henri IV", and Sándor Petőfi's plaque under "Petőfi Sándor".
 *
 * All of it is read from the kept copies; nothing is asked of an outside
 * service. A person neither copy names is missing, so that a run on a database
 * without them does not take a held place for one nobody is named at.
 */

import { pool } from '../../../db/index.js';
import type { ListedPerson } from '../../famousPeople/people.js';

/** Every name of each person, by item, as the copies write them. */
export async function namesOfPeople(people: readonly ListedPerson[]): Promise<Map<string, string[]>> {
  if (people.length === 0) return new Map();
  const { rows } = await pool.query<{ item: string; names: string[] }>(
    `SELECT named.item, array_agg(DISTINCT named.name ORDER BY named.name) AS names
       FROM (SELECT id AS item, label AS name FROM wikidata_labels WHERE id = ANY($1::text[]) AND label IS NOT NULL
              UNION ALL
             SELECT id, title FROM wikidata_sitelinks WHERE id = ANY($1::text[]) AND site ~ 'wiki$' AND site <> ALL($2::text[])
              UNION ALL
             SELECT i.item, replace(p.title, '_', ' ')
               FROM enwiki_page_items i JOIN enwiki_pages p ON p.id = i.page AND p.namespace = 0
              WHERE i.item = ANY($1::text[])) named
      GROUP BY named.item`,
    // Commons' gallery and Wikispecies' page are no Wikipedia article.
    [[...new Set(people.map(({ wikidata }) => wikidata))], ['commonswiki', 'specieswiki']],
  );
  const read = new Map(rows.map(({ item, names }) => [item, names]));
  return new Map(people.flatMap(({ wikidata, name }) => {
    const names = read.get(wikidata);
    return names ? [[wikidata, [name, ...names]] as const] : [];
  }));
}
