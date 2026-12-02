/**
 * The ground a map draws an area or a line as (ADR-0218 decision 5, #2652): its
 * outline or its line, from the zoom at which it reads on screen, and the pin it
 * stands at below that zoom.
 *
 * Asked of the places a region's batch already answers for, so the batch's
 * gates (what the list shows, its sections) are the only ones: a place is drawn
 * as its ground exactly where its points would have been drawn.
 */

import type { PlaceGround } from '../../api/responses/experiences.js';
import { pool } from '../../db/index.js';
import { standsOnGroundSql } from '../../db/readerPredicates.js';

interface GroundRow {
  id: number;
  shape: PlaceGround['shape'];
  pin: PlaceGround['pin'];
  extent: PlaceGround['extent'];
  shape_min_zoom: number;
  geometry: PlaceGround['geometry'];
}

/**
 * The ground of each of `placeIds` that stands on its own outline or line,
 * keyed by the place's id as JSON carries it. Cut past 5,000 vertices as the
 * place's own read cuts its outline (`getExperience`): 0.0002° is about 20 m,
 * and nothing the catalogue holds reaches the cut today.
 */
export async function groundsOf(placeIds: readonly number[]): Promise<Record<string, PlaceGround>> {
  if (placeIds.length === 0) return {};
  const { rows } = await pool.query<GroundRow>(
    `SELECT e.id, e.shape,
            json_build_array(ST_X(e.pin), ST_Y(e.pin)) AS pin,
            e.extent,
            e.shape_min_zoom,
            ST_AsGeoJSON(CASE WHEN ST_NPoints(g.drawn) > 5000
                              THEN ST_SimplifyPreserveTopology(g.drawn, 0.0002)
                              ELSE g.drawn END)::json AS geometry
       FROM experiences e
      CROSS JOIN LATERAL (SELECT ground_drawn(e.shape, e.boundary, e.path) AS drawn) g
      WHERE e.id = ANY($1::int[])
        AND ${standsOnGroundSql('e')}
        AND g.drawn IS NOT NULL`,
    [placeIds],
  );
  const grounds: Record<string, PlaceGround> = {};
  for (const row of rows) {
    grounds[row.id] = {
      shape: row.shape,
      pin: row.pin,
      extent: row.extent,
      shape_min_zoom: row.shape_min_zoom,
      geometry: row.geometry,
    };
  }
  return grounds;
}
