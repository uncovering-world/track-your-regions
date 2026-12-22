/**
 * The countries a place stands in, read from its placement under the neutral
 * point of view (`place_countries()`, `neutralPovSql`, ADR-0232 decision 5,
 * #2977), as their Wikidata items, for a run that knows the place by its item:
 * the language its own article is read in follows the ground, never a country
 * the item names (`P17`, ADR-0252). Arabat Fortress, whose item names Russia and
 * Ukraine, stands in Ukraine under GADM's reading; Visoki Dečani, whose item
 * names Serbia, in Kosovo; Mediolanum, whose item names a state long gone, in
 * Italy.
 *
 * An item the catalogue has not placed yet, an arrival above all, is read by
 * its own coordinate: the country of the leaf it lies in, by the rule placement
 * places a point by (`point_regions()`). So the monastery of St Anastasia in
 * Zhytomyr (Q4180734), which has no label and articles in Polish, Russian and
 * Ukrainian, is named in Ukrainian from its first run, and not in Polish until
 * it is placed. An item neither placed nor on any leaf has no entry.
 */

import { pool } from '../../../db/index.js';
import { kindRecordSql, MEMBERSHIPS } from '../../../db/membership.js';
import { neutralPovSql } from '../../../db/placeRegionNames.js';

/** Item ids by their number. */
const byItem = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));

/** Where an item says it stands. */
export interface ItemPoint { lat: number; lon: number }

/**
 * Each item's countries, by their items in item order: its place's, else those
 * its own point (`points`) lies in; an item with neither is left out.
 */
export async function placedCountriesOf(
  qids: readonly string[], points: ReadonlyMap<string, ItemPoint> = new Map(),
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!qids.length) return out;
  const { rows } = await pool.query<{ qid: string; item: string }>(
    `WITH places AS (
       SELECT DISTINCT m.experience_id, m.external_id
         FROM ${MEMBERSHIPS} m
        WHERE ${kindRecordSql('m')} AND m.external_id = ANY ($1::text[])
     )
     SELECT DISTINCT p.external_id AS qid, c.item
       FROM places p
       JOIN place_countries(ARRAY(SELECT experience_id FROM places), ${neutralPovSql}) pc ON pc.experience_id = p.experience_id
       JOIN countries c ON c.id = pc.country_id AND c.item IS NOT NULL`,
    [[...new Set(qids)]],
  );
  for (const { qid, item } of rows) out.set(qid, [...(out.get(qid) ?? []), item]);
  const unplaced = [...new Set(qids)].flatMap((qid) => {
    const at = out.has(qid) ? undefined : points.get(qid);
    return at ? [{ qid, ...at }] : [];
  });
  for (const { qid, item } of await countriesAtPoints(unplaced)) out.set(qid, [...(out.get(qid) ?? []), item]);
  for (const items of out.values()) items.sort(byItem);
  return out;
}

/** The countries of the leaves each point lies in, in the world views the neutral point of view attributes. */
async function countriesAtPoints(asked: ReadonlyArray<{ qid: string } & ItemPoint>): Promise<Array<{ qid: string; item: string }>> {
  if (!asked.length) return [];
  const { rows } = await pool.query<{ n: number; item: string }>(
    `WITH views AS (
       SELECT DISTINCT r.world_view_id AS id FROM attributions a JOIN regions r ON r.id = a.region_id WHERE a.pov_id = ${neutralPovSql}
     )
     SELECT DISTINCT h.point_id AS n, c.item
       FROM views v
      CROSS JOIN LATERAL point_regions(
              $1::int[],
              ARRAY(SELECT ST_SetSRID(ST_MakePoint(t.lon, t.lat), 4326)
                      FROM unnest($2::float8[], $3::float8[]) WITH ORDINALITY AS t(lon, lat, n) ORDER BY t.n),
              v.id) h
       JOIN regions leaf ON leaf.id = h.region_id AND leaf.is_leaf AND NOT leaf.ended
       JOIN attributions a ON a.region_id = leaf.id AND a.pov_id = ${neutralPovSql}
       JOIN countries c ON c.id = a.country_id AND c.item IS NOT NULL`,
    [asked.map((_, n) => n), asked.map(({ lon }) => lon), asked.map(({ lat }) => lat)],
  );
  return rows.map(({ n, item }) => ({ qid: asked[n].qid, item }));
}
