/**
 * The ground a map draws an area or a line as (ADR-0218 decision 5, #2652): its
 * outline or its line, from the zoom at which it reads on screen, and the pin it
 * stands at below that zoom. And the outline of a serial object drawn under its
 * parts' pins from its zoom, with no pin of its own (ADR-0239): the Berlin
 * Modernism Housing Estates.
 *
 * Asked of the places a region's batch already answers for, so the batch's
 * gates (what the list shows, its sections) are the only ones: a place is drawn
 * as its ground exactly where its points would have been drawn.
 */

import type { PlaceGround } from '../../api/responses/experiences.js';
import { pool } from '../../db/index.js';
import { drawsItsGroundSql, hasPinSql, shownByPartsSql } from '../../db/readerPredicates.js';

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
 * cosine at the middle of the place's frame.
 */
const HALF_PIXEL_AT_18 = 0.5 * 360 / (512 * 2 ** 18);

/**
 * How many half pixels the longer side of a place's frame is cut into: half a
 * pixel where the frame spans 1,024 pixels, about a laptop's map (ADR-0239). A
 * national park is drawn whole and seldom looked at along its fence: the
 * Okavango Delta's 107,441 vertices would send 662 kB in Botswana's batch, and
 * cut by its 250 km frame they would send 212 kB, which `GROUND_VERTEX_BUDGET`
 * then caps. A square 200 m across is cut finer than `HALF_PIXEL_AT_18`,
 * which then stands.
 */
const FRAME_HALF_PIXELS = 2048;

/**
 * The most vertices one place's ground is sent with, about 18 kB (ADR-0239
 * decision 4): where the cut by its size leaves more, the cut doubles until
 * it fits (`ground_within()`). The Okavango Delta's 212 kB becomes 10; nobody
 * reads a delta's channels off our outline, which the basemap's water draws,
 * and the outline only has to say the traveller is inside the site.
 */
const GROUND_VERTEX_BUDGET = 800;

/**
 * The ground of each of `placeIds` drawn from a zoom (`drawsItsGroundSql`),
 * keyed by the place's id as JSON carries it.
 *
 * Sent lighter than the layer read it and drawn the same (#2762): a vertex
 * within half a pixel of the line its kept neighbours draw goes, at zoom 18 or
 * where its frame spans 1,024 pixels, whichever is coarser, cut coarser again
 * where that leaves over `GROUND_VERTEX_BUDGET` vertices, and a coordinate
 * keeps six decimals, 11 cm. The layer holds a square's curb to the
 * centimetre, which no screen shows. The simplification preserves topology,
 * as every one that reaches a query does (ADR-0036,
 * `renderedRungTopology.test.ts`). The six decimals are a snap to their grid
 * rather than the serializer's rounding alone: the snap drops a piece the grid
 * collapses, a hole or a stretch of line narrower than 11 cm, where rounding
 * would send it as a ring or a line of one repeated point (the Gleinalm
 * Tunnel's line holds one such piece). `ST_Multi` keeps the one-part outline
 * or line they hand back as a polygon or a line the multi the schema sends.
 * Both terms are in degrees of latitude, which span the most pixels: the
 * frame's width in degrees of longitude is scaled by the cosine as the zoom-18
 * pixel is, so Svalbard's frame is cut no coarser north to south than a
 * frame at the equator. A serial object is drawn by its outline, framed by
 * the outline's own box here since it holds no `extent`.
 */
export async function groundsOf(placeIds: readonly number[]): Promise<Record<string, PlaceGround>> {
  if (placeIds.length === 0) return {};
  const { rows } = await pool.query<GroundRow>(
    `SELECT e.id, e.shape,
            CASE WHEN ${hasPinSql('e')} THEN json_build_array(ST_X(e.pin), ST_Y(e.pin)) END AS pin,
            e.extent,
            e.shape_min_zoom,
            ST_AsGeoJSON(ST_Multi(ST_SnapToGrid(ground_within(g.drawn, GREATEST(
              $2 * f.cos_lat,
              GREATEST(CASE WHEN f.box[1] > f.box[3] THEN f.box[3] + 360 - f.box[1] ELSE f.box[3] - f.box[1] END * f.cos_lat,
                       f.box[4] - f.box[2]) / $3), $4), 0.000001)), 6)::json AS geometry
       FROM experiences e
      CROSS JOIN LATERAL (
        SELECT CASE WHEN ${shownByPartsSql('e')} THEN e.boundary ELSE ground_drawn(e.shape, e.boundary, e.path) END AS drawn) g
      CROSS JOIN LATERAL (SELECT b.box, cos(radians((b.box[2] + b.box[4]) / 2)) AS cos_lat
                            FROM (SELECT COALESCE(e.extent, ground_extent(g.drawn)) AS box) b) f
      WHERE e.id = ANY($1::int[])
        AND ${drawsItsGroundSql('e')}
        AND g.drawn IS NOT NULL`,
    [placeIds, HALF_PIXEL_AT_18, FRAME_HALF_PIXELS, GROUND_VERTEX_BUDGET],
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
