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
 * Half a pixel at zoom 18 on 512-pixel tiles, in degrees of longitude: 15 cm
 * at the equator. The map's ground source tiles to zoom 18 (MapLibre's default
 * `maxzoom`) and simplifies each zoom below it by 0.375 of a pixel there, so a
 * vertex this close to the line through its neighbours changes no zoom a
 * visitor reads a square's curb or a bridge's deck at against the basemap's
 * (#2762). A degree of latitude spans more of Web Mercator's pixels than a
 * degree of longitude by 1 / cos(latitude), so the read scales it by the
 * cosine at the place's pin.
 */
const HALF_PIXEL_AT_18 = 0.5 * 360 / (512 * 2 ** 18);

/**
 * The ground of each of `placeIds` that stands on its own outline or line,
 * keyed by the place's id as JSON carries it.
 *
 * Sent lighter than the layer read it and drawn the same (#2762): a vertex
 * within `HALF_PIXEL_AT_18` of the line its kept neighbours draw goes, and a
 * coordinate keeps six decimals, 11 cm. The layer holds a square's curb to the
 * centimetre, which no screen shows. The simplification preserves topology,
 * as every one that reaches a query does (ADR-0036,
 * `renderedRungTopology.test.ts`). The six decimals are a snap to their grid
 * rather than the serializer's rounding alone: the snap drops a piece the grid
 * collapses, a hole or a stretch of line narrower than 11 cm, where rounding
 * would send it as a ring or a line of one repeated point (the Gleinalm
 * Tunnel's line holds one such piece). `ST_Multi` keeps the one-part outline
 * or line they hand back as a polygon or a line the multi the schema sends.
 * Past 5,000 vertices the cut stays the
 * place's own read's (`getExperience`): 0.0002° is about 20 m, and nothing the
 * catalogue holds reaches it today.
 */
export async function groundsOf(placeIds: readonly number[]): Promise<Record<string, PlaceGround>> {
  if (placeIds.length === 0) return {};
  const { rows } = await pool.query<GroundRow>(
    `SELECT e.id, e.shape,
            json_build_array(ST_X(e.pin), ST_Y(e.pin)) AS pin,
            e.extent,
            e.shape_min_zoom,
            ST_AsGeoJSON(ST_Multi(ST_SnapToGrid(ST_SimplifyPreserveTopology(g.drawn,
                           CASE WHEN ST_NPoints(g.drawn) > 5000 THEN 0.0002
                                ELSE $2 * cos(radians(ST_Y(e.pin))) END), 0.000001)), 6)::json AS geometry
       FROM experiences e
      CROSS JOIN LATERAL (SELECT ground_drawn(e.shape, e.boundary, e.path) AS drawn) g
      WHERE e.id = ANY($1::int[])
        AND ${standsOnGroundSql('e')}
        AND g.drawn IS NOT NULL`,
    [placeIds, HALF_PIXEL_AT_18],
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
