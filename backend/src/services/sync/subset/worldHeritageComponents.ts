/**
 * The items naming a World Heritage site, with the marks that make one of them
 * a component (#3078), read off the local subset as `fetchSiteComponentItems`
 * (`unescoWikidataComponents.ts`) asks the live service: a World Heritage Site
 * ID (`P757`) of the site at any rank but deprecated; a standing designation
 * (`P1435`) qualified `P361` with the site's item; and what is part (`P361`) of
 * the site's item at its best rank, with the inventory codes (`P217`) of its
 * standing World Heritage designations. A standing statement is one not
 * deprecated with no end time (`STANDING`), as the live query filters it.
 */

import { pool } from '../../../db/index.js';
import { PART_OF_SITE_ITEM, WORLD_HERITAGE_SITE_ITEM } from '../heritageStatements.js';
import type { SiteComponentItem } from '../unescoWikidataComponents.js';
import { BEST, STANDING, termsOf } from './entities.js';
import { onEarthSql } from './kit.js';

interface MarkRow {
  item: string;
  whc: string | null;
  codes: string[] | null;
  officials: string[] | null;
  designated: boolean;
  part_of: boolean;
}

/** The inventory codes (`P217`) of the statement `alias`, as text. */
const codesSql = (alias: string): string =>
  `ARRAY(SELECT q #>> '{}' FROM jsonb_array_elements(COALESCE(${alias}.qualifiers -> 'P217', '[]'::jsonb)) q)`;

/** The official names (`P1448`, monolingual) of the statement `alias`, as text. */
const officialsSql = (alias: string): string =>
  `ARRAY(SELECT q ->> 'text' FROM jsonb_array_elements(COALESCE(${alias}.qualifiers -> 'P1448', '[]'::jsonb)) q)`;

/** One row a mark: `$1` the site's id, `$2` its items, `$3` the World Heritage designations. */
const MARKS_SQL = `
  SELECT c.subject AS item, c.value #>> '{}' AS whc, NULL::text[] AS codes, NULL::text[] AS officials,
         false AS designated, false AS part_of
    FROM wikidata_claims c
   WHERE c.property = 'P757' AND c.rank >= 0 AND jsonb_typeof(c.value) = 'string'
     AND starts_with(c.value #>> '{}', $1)
  UNION ALL
  SELECT c.subject, NULL, ${codesSql('c')}, ${officialsSql('c')}, true, false
    FROM wikidata_claims c
   WHERE c.property = 'P1435' AND ${STANDING('c')}
     AND COALESCE(c.qualifiers -> 'P361', '[]'::jsonb) ?| $2::text[]
  UNION ALL
  SELECT p.subject, NULL, d.codes, d.officials, COALESCE(cardinality(d.codes) > 0, false), true
    FROM wikidata_claims p
    LEFT JOIN LATERAL (
      SELECT array_agg(DISTINCT code) FILTER (WHERE code IS NOT NULL) AS codes,
             array_agg(DISTINCT official) FILTER (WHERE official IS NOT NULL) AS officials
        FROM wikidata_claims d
        LEFT JOIN LATERAL unnest(${codesSql('d')}) AS code ON true
        LEFT JOIN LATERAL unnest(${officialsSql('d')}) AS official ON true
       WHERE d.subject = p.subject AND d.property = 'P1435' AND d.value_item = ANY($3::text[])
         AND d.qualifiers ? 'P217' AND ${STANDING('d')}
    ) d ON true
   WHERE p.property = 'P361' AND p.value_item = ANY($2::text[]) AND p.rank >= 0 AND ${BEST('p')}
  ORDER BY item, whc, codes, officials`;

/** Each item's coordinates on the Earth at their best rank. */
const POINTS_SQL = `
  SELECT c.subject AS item, (c.value->>'latitude')::float8 AS lat, (c.value->>'longitude')::float8 AS lon
    FROM wikidata_claims c
   WHERE c.subject = ANY($1::text[]) AND c.property = 'P625' AND c.rank >= 0 AND ${BEST('c')}
     AND c.value ? 'latitude' AND ${onEarthSql('c')}
   ORDER BY c.subject, c.statement_id`;

const addOnce = (list: string[], values: ReadonlyArray<string | null>): void => {
  for (const value of values) if (value && !list.includes(value)) list.push(value);
};

/** The marks of each item, one entry an item, folded from its rows. */
function foldMarks(rows: readonly MarkRow[]): Map<string, SiteComponentItem> {
  const byItem = new Map<string, SiteComponentItem>();
  for (const row of rows) {
    const read = byItem.get(row.item) ?? {
      item: row.item, whcIds: [], codes: [], designated: false, partOf: false, coordinates: [], label: null, otherLabel: null, officialNames: [],
    };
    addOnce(read.whcIds, [row.whc]);
    addOnce(read.codes, row.codes ?? []);
    addOnce(read.officialNames, row.officials ?? []);
    read.designated ||= row.designated;
    read.partOf ||= row.part_of;
    byItem.set(row.item, read);
  }
  return byItem;
}

/** The items naming the site `site` (its List id, `868`) whose item is one of `siteItems`, with their marks. */
export async function subsetSiteComponents(site: string, siteItems: readonly string[]): Promise<SiteComponentItem[]> {
  const marks = await pool.query<MarkRow>(MARKS_SQL, [site, [...siteItems], [WORLD_HERITAGE_SITE_ITEM, PART_OF_SITE_ITEM]]);
  const byItem = foldMarks(marks.rows);
  const items = [...byItem.keys()];
  if (items.length === 0) return [];
  const points = await pool.query<{ item: string; lat: number; lon: number }>(POINTS_SQL, [items]);
  for (const row of points.rows) {
    // As the live service writes a coordinate (`wdt:P625`), so both doors choose alike.
    byItem.get(row.item)!.coordinates.push(`Point(${Number(row.lon)} ${Number(row.lat)})`);
  }
  // The English label first, as the live question reads it apart; the chain's after the official name.
  const english = await termsOf(items, ['en']);
  const terms = await termsOf(items);
  for (const [item, read] of byItem) {
    read.label = english.get(item)?.label || null;
    read.otherLabel = terms.get(item)?.label || null;
  }
  return [...byItem.values()];
}
