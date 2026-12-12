/**
 * The World Heritage List as a coverage survey reads it (#1981): the
 * properties and their components the catalogue's UNESCO run holds, read off
 * the catalogue's own rows. The run reads UNESCO's open dataset (`whc001` on
 * data.unesco.org, CC BY-SA 4.0, kept as a local copy, `unescoApi.ts`) as a program under its
 * operator's rules (ADR-0148). A survey's agent, reading pages, may not read
 * whc.unesco.org, whose pages answer 403 to its fetch tool, nor fetch the
 * dataset's `/api/` paths, which its robots.txt closes to every agent but
 * Googlebot (`docs/sources/site-access.md`). So the survey reads what the run already
 * holds rather than fetch the dataset a second time.
 *
 * A property is a place holding a membership of the World Heritage source the
 * source still lists; its components are its list lines, its records in World
 * Heritage components (ADR-0198, ADR-0200): a part's line by the part's name,
 * a site of one line's own line by the name the list gives it. A line the
 * list no longer gives is left out. In reference order.
 */

import type { Pool, PoolClient } from 'pg';
import { MEMBERSHIPS, componentRecordSql } from '../../db/membership.js';
import { neutralPovSql } from '../../db/placeRegionNames.js';

/** The World Heritage source, as seeded. */
const UNESCO_SOURCE_ID = 1;

export interface WorldHeritageProperty {
  /** UNESCO's id of the property, `274` for Machu Picchu. */
  id: string;
  name: string;
  countries: string[];
  /** Each component as UNESCO lists it: its reference (`1459-007`) and its name. */
  components: Array<{ ref: string; name: string | null }>;
}

/**
 * The properties in any of `countries` (ISO 3166-1 alpha-2 codes, as a survey
 * names a country, against the registry's keys of the countries the property
 * is placed in under the neutral point of view, `place_countries()`, ADR-0232
 * decision 5, never a country a source names, ADR-0252) or with any of `ids`,
 * each with its components, in UNESCO's order, and its countries named by
 * their keys. Victoria Falls, placed by its pin on the Zambian bank, reads ZM.
 */
export async function worldHeritageReading(
  query: Pick<Pool | PoolClient, 'query'>,
  { countries = [], ids = [] }: { countries?: readonly string[]; ids?: readonly string[] },
): Promise<WorldHeritageProperty[]> {
  const result = await query.query<{ id: string; name: string; countries: string[] | null; components: Array<{ ref: string; name: string | null }> | null }>(
    `SELECT m.external_id AS id, e.name,
            (SELECT array_agg(DISTINCT reg.key::text ORDER BY reg.key::text)
               FROM place_countries(ARRAY[e.id], ${neutralPovSql}) pc JOIN countries reg ON reg.id = pc.country_id) AS countries,
            (SELECT json_agg(json_build_object('ref', c.ref, 'name', c.name) ORDER BY c.ref)
               FROM (SELECT rec.external_id AS ref,
                            CASE WHEN rec.experience_id = rec.whole_id THEN rec.reported_name ELSE part.name END AS name
                       FROM ${MEMBERSHIPS} rec
                       JOIN experiences part ON part.id = rec.experience_id
                      WHERE rec.whole_id = e.id AND ${componentRecordSql('rec')} AND rec.missing_since IS NULL) c) AS components
       FROM ${MEMBERSHIPS} m
       JOIN experiences e ON e.id = m.experience_id AND e.merged_into_id IS NULL
      WHERE m.source_id = $1 AND m.missing_since IS NULL
        AND (EXISTS (SELECT 1 FROM place_countries(ARRAY[e.id], ${neutralPovSql}) pc JOIN countries reg ON reg.id = pc.country_id
                      WHERE upper(reg.key) = ANY ($2::text[]))
             OR m.external_id = ANY($3::text[]))
      ORDER BY (substring(m.external_id from '^[0-9]+'))::int, m.external_id`,
    [UNESCO_SOURCE_ID, countries.map((code) => code.toUpperCase()), [...ids]],
  );
  return result.rows.map(row => ({
    id: row.id, name: row.name, countries: row.countries ?? [], components: row.components ?? [],
  }));
}
