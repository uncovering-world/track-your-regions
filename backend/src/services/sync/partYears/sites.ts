/**
 * The World Heritage sites extended since their inscription, with the parts
 * the list gives them now and the articles about them (#3562, ADR-0322), as
 * the catalogue holds them: what `readPartYears` starts from.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import { COMPONENT_SOURCE_ID, MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { HELD_START_JOIN, HELD_START_SQL, type HeldStart } from './heldStart.js';

/** An article as Wikidata's sitelinks name it: the edition's site key and its title. */
export interface ArticleName {
  wiki: string;
  title: string;
}

export interface SitePart {
  record: number;
  /** The number the list gives it: `598bis-008`. */
  ref: string;
  listed: string | null;
  name: string;
  /** Where the list puts it, which tells two parts under one number and one name apart. */
  lon: number | null;
  lat: number | null;
  held: HeldStart;
  /** The year the runs first saw the part on the list, and the moment, to compare with another part's. */
  seen_year: number;
  seen_at: string;
  /** The articles about the part, by its item and by the place. */
  articles: ArticleName[];
  url: string | null;
}

export interface ExtendedSite {
  site: string;
  place: number;
  name: string;
  /** The articles the site's items have, and the one the catalogue holds of it. */
  articles: ArticleName[];
  url: string | null;
  /** The parts the list names now. */
  parts: SitePart[];
  /** Whether a part of the site has left the list, perhaps one it was inscribed with. */
  lost_parts: boolean;
}

/** Every Wikipedia article the local subset names of the items `items`, as `ArticleName`s in JSON. */
const articlesSql = (items: string): string => `
  COALESCE((SELECT jsonb_agg(DISTINCT jsonb_build_object('wiki', s.site, 'title', s.title))
              FROM workbench.wikidata_sitelinks s
             WHERE s.id = ANY(${items}) AND s.site LIKE '%wiki'
               AND s.site NOT IN ('commonswiki', 'specieswiki', 'metawiki', 'mediawikiwiki', 'sourceswiki', 'wikidatawiki')), '[]')`;

/** The sites numbered `$1` with their listed parts, a row each. */
export const EXTENDED_SITES_SQL = `
  SELECT sm.external_id AS site, e.id AS place, e.name, e.metadata ->> 'wikipediaUrl' AS url,
         ${articlesSql('sm.wikidata_items')} AS articles,
         EXISTS (SELECT 1 FROM ${MEMBERSHIPS} gone
                  WHERE gone.source_id = ${COMPONENT_SOURCE_ID} AND gone.whole_id = e.id AND gone.experience_id <> e.id
                    AND gone.missing_since IS NOT NULL) AS lost_parts,
         (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.record) FROM (
            SELECT rec.id AS record, rec.external_id AS ref, rec.reported_name AS listed, part.name,
                   ST_X(rec.reported_location) AS lon, ST_Y(rec.reported_location) AS lat,
                   part.metadata ->> 'wikipediaUrl' AS url, ${HELD_START_SQL} AS held,
                   extract(year FROM rec.created_at)::int AS seen_year, rec.created_at AS seen_at,
                   ${articlesSql('rec.wikidata_items')} AS articles
              FROM ${MEMBERSHIPS} rec
              JOIN experiences part ON part.id = rec.experience_id
              ${HELD_START_JOIN}
             WHERE rec.source_id = ${COMPONENT_SOURCE_ID} AND rec.whole_id = e.id AND rec.experience_id <> e.id
               AND rec.missing_since IS NULL) p) AS parts
    FROM ${MEMBERSHIPS} sm
    JOIN experiences e ON e.id = sm.experience_id
   WHERE sm.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND sm.whole_id IS NULL AND sm.external_id = ANY($1::text[])`;

/** The sites of `numbers` the list names parts of. */
export async function extendedSites(numbers: readonly string[]): Promise<ExtendedSite[]> {
  if (numbers.length === 0) return [];
  const { rows } = await pool.query<ExtendedSite & { parts: SitePart[] | null }>(EXTENDED_SITES_SQL, [numbers]);
  return rows.filter((row) => row.parts !== null).sort((a, b) => Number(a.site) - Number(b.site));
}
