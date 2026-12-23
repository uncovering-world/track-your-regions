/**
 * The ground a kept shape of the gold and the catalogue's outline have in common
 * (#3430): their intersection over their union, 1 for one ground and 0 for two
 * that do not meet. The catalogue names the OpenStreetMap objects it read, which
 * a shape of another source has none of, so the two are held together on the
 * ground. The share is written into the catalogue's statement, where the
 * comparison and its report read it. A shape of several pieces that overlap or
 * share an edge is one ground: `method=structure` joins the pieces, where the
 * default would cut a hole at each overlap.
 */
import type { PoolClient } from 'pg';
import type { Found } from './align.js';

/** Give the catalogue outline of each found place whose gold keeps a polygon its share of common ground. */
export async function readCommonGround(client: PoolClient, found: Found[]): Promise<void> {
  for (const { gold, catalogue } of found) {
    const outline = catalogue.statements.outline?.[0];
    if (!outline || catalogue.sort !== 'place' || !gold.shape?.type.endsWith('Polygon')) continue;
    const { rows } = await client.query<{ common: number | null }>(
      `WITH kept AS (SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($2), 4326), 'method=structure') AS geom),
            shown AS (SELECT ST_MakeValid(g.geom, 'method=structure') AS geom FROM record_geometries g WHERE g.id = shown_view($1, 'outline'))
       SELECT ST_Area(ST_Intersection(kept.geom, shown.geom)::geography)
              / NULLIF(ST_Area(ST_Union(kept.geom, shown.geom)::geography), 0) AS common FROM kept, shown`,
      [catalogue.id, JSON.stringify(gold.shape)]);
    const common = rows[0]?.common ?? 0;
    outline.value = { ...(outline.value as object), common_ground: Math.round(common * 100) / 100 };
  }
}
