import { pool } from './index.js';
import { neutralPovSql } from './placeRegionNames.js';

/** What a point stands on: whether a base-layer leaf holds it, and the ISO code of that leaf's one country, null where it has none. */
export interface PointGround {
  onLand: boolean;
  country: string | null;
}

/**
 * What each of `points` stands on, in their order, for a writer that has to
 * know it before the place is placed: by the base-layer leaf that holds the
 * point (`point_regions()`, as placement places it) and its country under the
 * neutral point of view. No leaf holds a point a few metres off a coast. A
 * region above the leaves says nothing, though one that was a leaf keeps its
 * country.
 */
export async function groundOfPoints(points: ReadonlyArray<{ lon: number; lat: number }>): Promise<PointGround[]> {
  if (points.length === 0) return [];
  const { rows } = await pool.query<{ point_id: number; iso_code: string | null }>(
    `SELECT h.point_id, min(c.iso_code) AS iso_code
       FROM point_regions(
              ARRAY(SELECT generate_series(1, cardinality($1::float8[]))),
              ARRAY(SELECT ST_SetSRID(ST_MakePoint(t.lon, t.lat), 4326)
                      FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS t(lon, lat, n) ORDER BY t.n),
              (SELECT min(w.id) FROM world_views w WHERE w.source_type IN ('base_layer', 'base_layer_done'))) h
       JOIN regions leaf ON leaf.id = h.region_id AND leaf.is_leaf
       LEFT JOIN attributions a ON a.region_id = h.region_id AND a.pov_id = ${neutralPovSql}
       LEFT JOIN countries c ON c.id = a.country_id
      GROUP BY h.point_id`,
    [points.map(({ lon }) => lon), points.map(({ lat }) => lat)],
  );
  const held = new Map(rows.map(row => [row.point_id, row.iso_code]));
  return points.map((_, n) => ({ onLand: held.has(n + 1), country: held.get(n + 1) ?? null }));
}

/** The ISO code of the country each of `points` lies in, in their order (`groundOfPoints`); null where no leaf holds the point or the leaf has no one country. */
export async function countriesOfPoints(points: ReadonlyArray<{ lon: number; lat: number }>): Promise<Array<string | null>> {
  return (await groundOfPoints(points)).map(({ country }) => country);
}
