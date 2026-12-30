/**
 * The ground a map draws an area or a line as (ADR-0218 decision 5, #2652): its
 * outline or its line, from the zoom at which it is as long as its pin (ADR-0330),
 * and the pin it stands at below that zoom. A serial object has none: each of its places is
 * drawn as its own, keyed by the place's id (ADR-0242), so each of the Berlin
 * Modernism Housing Estates is hovered, chosen and ticked as itself.
 *
 * Read in two halves (ADR-0241). A region's points read carries where each
 * place stands, from which zoom it is drawn and the frame a fly-to fits
 * (`groundsOf`), asked of the places it already answers for. The outline or
 * line itself is read for the view the map draws (`groundShapesInView`), over
 * the same places (`regionPlaces.ts`), so the batch's gates (what the list
 * shows, its sections) are the only ones: a place is drawn as its ground
 * exactly where its points would have been drawn. One place's own read carries
 * both (`drawnGroundsOf`).
 */

import type { DrawnGround, GroundShape, PlaceGround } from '../../api/responses/experiences.js';
import { pool } from '../../db/index.js';
import { bboxIntersectsSql, type Bbox } from '../../db/bboxEnvelopes.js';
import { overPlacePins } from '../../db/placePins.js';
import { standsOnGroundSql } from '../../db/readerPredicates.js';
import { drawnFrom } from '@tyr/shared/drawnZoom';
import { commonsGroundSql } from '../../db/shownOutline.js';
import { notRejectedInSql } from './experienceRegionQuery.js';
import { REGION_PLACES_WITH, regionPinDrawnSql } from './regionPlaces.js';
import { toSixDecimals } from './experienceAnswerRows.js';

interface GroundRow {
  id: number;
  shape: PlaceGround['shape'];
  pin: PlaceGround['pin'];
  extent: PlaceGround['extent'];
  shape_min_zoom: number;
  commons: PlaceGround['commons'] | null;
}

/** Half a pixel at `zoom` on 512-pixel tiles, in degrees of longitude. */
function halfPixelAt(zoom: number): number {
  return 0.5 * 360 / (512 * 2 ** zoom);
}

/**
 * The finest zoom a ground is cut for: half a pixel at zoom 18 is 15 cm at
 * the equator. The map's ground source tiles to zoom 18 (MapLibre's default
 * `maxzoom`) and simplifies each zoom below it by 0.375 of a pixel there, so a
 * vertex this close to the line through its neighbours changes no zoom a
 * visitor reads a square's curb or a bridge's deck at against the basemap's
 * (#2762). A degree of latitude spans more of Web Mercator's pixels than a
 * degree of longitude by 1 / cos(latitude), so the read scales it by the
 * cosine at the middle of the place's frame.
 */
const FINEST_CUT_ZOOM = 18;

/**
 * How many half pixels the longer side of a place's frame is cut into: half a
 * pixel where the frame spans 1,024 pixels, about a laptop's map (ADR-0239). A
 * national park is drawn whole and seldom looked at along its fence: the
 * Okavango Delta's 107,441 vertices would send 662 kB in Botswana's batch, and
 * cut by its 250 km frame they would send 212 kB, which `GROUND_VERTEX_BUDGET`
 * then caps. A square 200 m across is cut finer than half a pixel at zoom 18,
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
 * The outline or line a place is drawn as, and the frame it is cut by, as the
 * lateral joins of a read over `experiences e`: `g.drawn`, and `f.box`, the
 * frame.
 */
const GROUND_JOINS = `
      CROSS JOIN LATERAL (SELECT ground_drawn(e.shape, e.boundary, e.path) AS drawn) g
      CROSS JOIN LATERAL (SELECT e.extent AS box, cos(radians((e.extent[2] + e.extent[4]) / 2)) AS cos_lat) f`;

/** A buffer that keeps a right angle a right angle, where the default one rounds it. */
const KEEPS_CORNERS = "'join=mitre mitre_limit=2'";

/** 12 m in degrees of latitude, one of which is 111,320 m. */
const WIDEST_TEETH_STEP = '12 / 111320.0';

/**
 * An outline without its teeth (#3738): the buttresses and doorways a surveyor
 * traced, which a fine line on the map draws as a ragged edge. Each piece is
 * widened, narrowed by twice as much and widened again, which fills a notch and
 * takes off a spur narrower than twice the step and leaves the rest where it
 * stood: Schönbrunn stays a palace of right angles. The step is a share of the
 * piece's area over its perimeter, about half the breadth of a long piece, so a
 * thin one is never wiped out, and it is `WIDEST_TEETH_STEP` at most.
 *
 * A piece takes the larger step that keeps it one piece with all its holes,
 * gives it no vertex more, so the budget holds and a sharp corner is not cut
 * off, and moves no part of it farther than three steps: a square's narrow arm
 * would go otherwise. Where neither does, the piece stays as it was read.
 * `OFFSET 0` keeps the planner from writing a buffer out once for each use.
 *
 * `outline` is in degrees, its longitudes scaled by the cosine for the work.
 */
function withoutTeethSql(outline: string): string {
  // Asked one after the other, so the smaller step is worked out only where the larger will not do.
  const withStep = (shareOfBreadth: number) => `(
              SELECT tried.smooth
                FROM (SELECT LEAST(${WIDEST_TEETH_STEP},${shareOfBreadth} * ST_Area(piece.geom) / NULLIF(ST_Perimeter(piece.geom), 0)) AS by OFFSET 0) step,
                     LATERAL (SELECT ST_Buffer(ST_Buffer(ST_Buffer(piece.geom, step.by, ${KEEPS_CORNERS}),
                                -2 * step.by, ${KEEPS_CORNERS}), step.by, ${KEEPS_CORNERS}) AS smooth OFFSET 0) tried
               WHERE ST_NumGeometries(tried.smooth) = 1
                 AND ST_NRings(tried.smooth) = ST_NRings(piece.geom)
                 AND ST_NPoints(tried.smooth) <= ST_NPoints(piece.geom)
                 AND ST_HausdorffDistance(piece.geom, tried.smooth) <= 3 * step.by)`;
  return `(SELECT ST_Affine(ST_Collect(COALESCE(${withStep(0.3)}, ${withStep(0.12)}, piece.geom)), 1 / f.cos_lat, 0, 0, 1, 0, 0)
         FROM ST_Dump(ST_Affine(${outline}, f.cos_lat, 0, 0, 1, 0, 0)) piece)`;
}

/**
 * The outline or line as GeoJSON, sent lighter than the layer read it and
 * drawn the same but for its teeth (`withoutTeethSql`), #2762: a vertex within
 * half a pixel of the line its kept neighbours draw goes, at the zoom it is
 * read for or where its frame spans 1,024 pixels, whichever is coarser, cut
 * coarser again where that leaves over `GROUND_VERTEX_BUDGET` vertices, and a coordinate keeps six decimals, 11 cm.
 * The layer holds a square's curb to the centimetre, which no screen shows.
 *
 * The teeth are taken off only where half a pixel is less than their widest
 * step, for a read up to about zoom 12: farther out no screen shows one, and working
 * them out took up to half of the read.
 *
 * The simplification preserves topology, as every one that reaches a query
 * does (ADR-0036, `renderedRungTopology.test.ts`). The six decimals are a snap
 * to their grid rather than the serializer's rounding alone: the snap drops a
 * piece the grid collapses, a hole or a stretch of line narrower than 11 cm,
 * where rounding would send it as a ring or a line of one repeated point (the
 * Gleinalm Tunnel's line holds one such piece). `ST_Multi` keeps the one-part
 * outline or line they hand back as a polygon or a line the multi the schema
 * sends. Both terms are in degrees of latitude, which span the most pixels:
 * the frame's width in degrees of longitude is scaled by the cosine as the
 * pixel is, so Svalbard's frame is cut no coarser north to south than a frame
 * at the equator.
 *
 * `cut` (half a pixel at the zoom read for, in degrees of longitude),
 * `halfPixels` and `budget` are where the three numbers sit in the caller's
 * parameters.
 */
function groundShapeSql(cut: number, halfPixels: number, budget: number): string {
  const cutToFit = `ground_within(g.drawn, GREATEST(
              $${cut} * f.cos_lat,
              GREATEST(CASE WHEN f.box[1] > f.box[3] THEN f.box[3] + 360 - f.box[1] ELSE f.box[3] - f.box[1] END * f.cos_lat,
                       f.box[4] - f.box[2]) / $${halfPixels}), $${budget})`;
  return `ST_AsGeoJSON(ST_Multi(ST_SnapToGrid(
            CASE WHEN ST_Dimension(g.drawn) = 2 AND $${cut} * f.cos_lat < ${WIDEST_TEETH_STEP} THEN ${withoutTeethSql(cutToFit)} ELSE ${cutToFit} END, 0.000001)), 6)::json`;
}

/**
 * Where a place standing on its ground stands, as every read sends it: its
 * pin and its frame to six decimals, as its pins are (#657), so the region's
 * batch and a place's own read send one ground. The zoom is the quarter the map
 * draws the place from (`drawnFrom`), whose few digits a continent's thousands of
 * grounds can carry, where the exact fraction would be noise.
 */
function groundOf(row: GroundRow): PlaceGround {
  return {
    shape: row.shape,
    pin: [toSixDecimals(row.pin[0]), toSixDecimals(row.pin[1])],
    extent: [toSixDecimals(row.extent[0]), toSixDecimals(row.extent[1]), toSixDecimals(row.extent[2]), toSixDecimals(row.extent[3])],
    shape_min_zoom: drawnFrom(row.shape_min_zoom),
    // Sent only where there is one: every other ground is OpenStreetMap's, and a region sends thousands.
    ...(row.commons ? { commons: row.commons } : {}),
  };
}

/**
 * The ground of each of `placeIds` that stands on one (`standsOnGroundSql`),
 * keyed by the place's id as JSON carries it, without its outline or line: a
 * region's points read sends where each stands, from which zoom it is drawn
 * and the frame a fly-to fits (`groundOf`), and the map reads the outline or
 * line itself for the view (`groundShapesInView`, ADR-0241).
 */
export async function groundsOf(placeIds: readonly number[]): Promise<Record<string, PlaceGround>> {
  if (placeIds.length === 0) return {};
  const { rows } = await pool.query<GroundRow>(
    `SELECT e.id, e.shape,
            json_build_array(ST_X(e.pin), ST_Y(e.pin)) AS pin,
            e.extent,
            e.shape_min_zoom,
            ${commonsGroundSql('e')} AS commons
       FROM experiences e
      WHERE e.id = ANY($1::int[])
        AND ${standsOnGroundSql('e')}`,
    [placeIds],
  );
  const grounds: Record<string, PlaceGround> = {};
  for (const row of rows) {
    grounds[row.id] = groundOf(row);
  }
  return grounds;
}

/**
 * The ground of each of `placeIds` with its outline or line, cut for every
 * zoom up to 18: one place's own read, which is what brings the ground of a
 * crowded-out place the region's batch leaves out, drawn as its outline or
 * line all the same (#2652).
 */
export async function drawnGroundsOf(placeIds: readonly number[]): Promise<Record<string, DrawnGround>> {
  if (placeIds.length === 0) return {};
  const { rows } = await pool.query<GroundRow & { geometry: GroundShape }>(
    `SELECT e.id, e.shape,
            json_build_array(ST_X(e.pin), ST_Y(e.pin)) AS pin,
            e.extent,
            e.shape_min_zoom,
            ${commonsGroundSql('e')} AS commons,
            ${groundShapeSql(2, 3, 4)} AS geometry
       FROM experiences e
       ${GROUND_JOINS}
      WHERE e.id = ANY($1::int[])
        AND ${standsOnGroundSql('e')}
        AND g.drawn IS NOT NULL`,
    [placeIds, halfPixelAt(FINEST_CUT_ZOOM), FRAME_HALF_PIXELS, GROUND_VERTEX_BUDGET],
  );
  const grounds: Record<string, DrawnGround> = {};
  for (const row of rows) {
    grounds[row.id] = { ...groundOf(row), geometry: row.geometry };
  }
  return grounds;
}

/** What the map asks of a region's grounds: its places, the box it looks at and the zoom it may draw them at before it asks again. */
export interface GroundsInView {
  regionId: number;
  box: Bbox;
  zoom: number;
  /** Whether what a curator rejected from the region is there too, as the points read decides it (`seesRejectedIn`). */
  withRejected: boolean;
}

/**
 * The outline or line of each place a region's points read answers for
 * (`regionPinDrawnSql`) that is drawn as its ground at `zoom` and meets the
 * box, keyed by the id of the place the pin is (ADR-0241): the place's own, or
 * one of a whole's places, drawn as its own ground (ADR-0242). A place drawn from a later zoom is
 * a pin there and sends nothing. The map asks ahead of its view (ADR-0330), so
 * `zoom` is the farthest in it draws this answer, and each ground is cut by half
 * a pixel there: a park seen whole from zoom 9 is
 * not sent with the vertices of its fence, and from zoom 18 on it is cut as a card's is.
 *
 * The box is tested against the ground itself, through the one rule of a box
 * across the antimeridian (`bboxIntersectsSql`).
 */
export async function groundShapesInView(
  { regionId, box, zoom, withRejected }: GroundsInView,
): Promise<Record<string, GroundShape>> {
  const rejected = withRejected ? '' : `AND ${notRejectedInSql('$1')}`;
  const { rows } = await pool.query<{ id: number; geometry: GroundShape }>(
    `${REGION_PLACES_WITH},
      -- The places drawn as their ground at this zoom, asked as the pins the
      -- map draws, on both arms (ADR-0100): a place's own, and a whole's places.
      drawn_here AS MATERIALIZED (
        ${overPlacePins(arm => `
        SELECT ${arm.pin}.id AS place_id FROM ${arm.from}
         WHERE ${standsOnGroundSql(arm.pin)} AND ${arm.pin}.shape_min_zoom <= $2
           AND ${regionPinDrawnSql(arm)}
           ${rejected}`)}
      )
      SELECT e.id, ${groundShapeSql(3, 4, 5)} AS geometry
        FROM experiences e
        ${GROUND_JOINS}
       WHERE e.id IN (SELECT place_id FROM drawn_here)
         AND g.drawn IS NOT NULL
         AND ${bboxIntersectsSql('g.drawn', box, { west: 6, south: 7, east: 8, north: 9 })}`,
    [regionId, zoom, halfPixelAt(Math.min(zoom, FINEST_CUT_ZOOM)), FRAME_HALF_PIXELS, GROUND_VERTEX_BUDGET,
      box.west, box.south, box.east, box.north],
  );
  const shapes: Record<string, GroundShape> = {};
  for (const row of rows) shapes[row.id] = row.geometry;
  return shapes;
}
