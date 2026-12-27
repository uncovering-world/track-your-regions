/**
 * The catalogue's places across the whole world, before a region is chosen
 * (#910).
 *
 * A world map of a kind is a read of *places*, not of objects: a serial World
 * Heritage site is one row and hundreds of places, and GET /api/experiences
 * answers objects and caps a page at 1000 of them. So this endpoint answers
 * pins, one per place, and nothing else — it is the map's source, not a list.
 * A place is one pin whatever number of sources gave it a coordinate
 * (ADR-0232 decision 3), and a whole is its leaves' pins: Seville's site is the
 * cathedral, the Alcázar and the Archivo de Indias, and no dot of its own.
 *
 * **Why an endpoint rather than a tile source.** The first build of this layer
 * was a Martin function (ADR-0061), and it worked; what it could not do was go
 * stale honestly. Martin holds an in-process cache keyed on the tile URL and
 * sends no cache headers, so a place a curator had just marked lost kept being
 * drawn: measured, the function answered 1336 bytes while Martin served the
 * old 1366 for as long as it was asked, and only a restart changed that. A
 * catalogue whose whole point is that curators change it cannot be served from
 * a cache nothing invalidates. Through the API the same read goes through React
 * Query, which the curation writes already invalidate.
 *
 * **Two tiers, because the map draws two different things.** Below the marker
 * band the layer is a density heatmap, which needs the weight of each cell
 * of a grid and nothing else; above it every point is a pin with a name, a
 * kind and a type. Measured
 * over the development catalogue on 2026-09-16, brotli q4 on the wire:
 *
 * | read | points | bytes |
 * |---|---|---|
 * | overview, every kind | 8 830 | 37 kB |
 * | overview, one kind (World Heritage) | 6 347 | 26 kB |
 * | markers, the widest box a reader can ask for | 4 692 | 103 kB |
 * | markers, a central-European box | 1 470 | 33 kB |
 * | every property over the whole catalogue | 8 830 | 267 kB |
 *
 * No tier carries a picture: a URL and a credit per point would outweigh the
 * marker read many times over, so the hover card asks for the one object the
 * pointer rests on (`experiencePictureController`, #927).
 *
 * The last row is what a single-tier endpoint would cost on the first screen.
 * The central-European row is *less* than the 66 kB vector tile covering the
 * same extent — per-feature framing is most of a tile's weight at marker zoom.
 *
 * **Columnar, not GeoJSON.** One array per field instead of a Feature object
 * per point: measured 125 kB against 267 kB with the same values in it, because
 * every GeoJSON feature repeats its own keys. The frontend builds the
 * FeatureCollection MapLibre wants once per read (`worldPoints.ts`), which is
 * the one place that shape is needed.
 *
 * **What a stranger may read here.** The four reader-facing questions of
 * `db/readerPredicates.ts`, composed from the same fragments every other
 * reader-facing read composes them from — which is the second reason this is an
 * endpoint: the tile function had to spell all four in SQL, a second runtime
 * for a rule that already had one.
 */

import type { z } from 'zod/v4';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { WorldPointsResponse } from '../../api/responses/worldPoints.js';
import type { worldPointsQuerySchema } from '../../types/index.js';
import type { PointsDetail } from './worldPointsVocabulary.js';
import { pool } from '../../db/index.js';
import { catalogueKindJoinSql, kindMembershipJoinSql, placeShownKindsSql, placeShownSql, shownKindsByPlaceSql } from '../../db/membership.js';
import { TODAY } from '../../db/readDays.js';
import { bboxIntersectsSql, parseBbox } from '../../db/bboxEnvelopes.js';
import { nameInKind, namingLivesSql, type NamingLife } from '../../db/lifePlaceNames.js';
import { overPlacePins, pinNameSql, pinRoughSql, type PlacePinArm } from '../../db/placePins.js';
import { castGroupSql } from '../../db/visits.js';

/**
 * Decimals a coordinate is rounded to, per tier.
 *
 * **Two at the overview, measured against the tier's own worst zoom rather than
 * the one the map opens on.** Two decimals is about 1 113 m at the equator. A
 * screen pixel is 78 km at zoom 1, where the first screen sits, and 6.9 km at
 * zoom 4.5, where this tier hands over to the markers — so the rounding is a
 * seventieth of a pixel at the opening and a sixth of one at the handover, and
 * invisible at both. It was worth 10.4 kB — the overview of every kind measured
 * 47.6 kB at three decimals and 37.2 at two — which was exactly what the map
 * root's total-size budget needed: three decimals put the first screen 2 930 B
 * over it.
 *
 * One decimal was measured too — 26.5 kB, another 10.7 off — and refused: 11 km
 * is 1.6 pixels at zoom 4.5, which is visible jitter in the last half-zoom
 * before the pins arrive.
 *
 * Five at marker zoom, where a pin is a claim about where to stand and a reader
 * may keep zooming past the band — a metre at the equator, which is finer than
 * any coordinate this catalogue holds is accurate.
 */
const DECIMALS: Record<PointsDetail, number> = { overview: 2, markers: 5 };

/**
 * The most pins one marker read answers.
 *
 * `bbox` is optional on both tiers — the overview *is* the whole world, and a
 * marker read wide enough to hold every longitude is a state
 * `worldPointsView.ts` can legitimately produce — so without a cap the work per
 * request grows with the catalogue and nothing bounds it. `publicReadLimiter`
 * bounds how often a stranger may ask, not how much each ask costs, and this is
 * the widest anonymous read the product has. When it binds the answer says
 * `truncated` rather than quietly drawing part of the world, and the map draws
 * the pins it has (`worldCappedMarkerLayer`).
 */
const MAX_POINTS = 20000;

/**
 * The overview's grid, finest first, in degrees (#3100).
 *
 * The overview is the heat's read, and a heat needs density, not one point per
 * place: a read of one point per place grows with the catalogue and stops at
 * the marker cap, which the catalogue passes (21 081 places, 22 291 pins, on the
 * development database on 2026-12-17). So the overview
 * answers one point per cell that holds a place, at the mean of its places,
 * weighted by how many there are; the heat sums the weights as it summed the
 * points.
 *
 * **A tenth of a degree, 11 km at the equator, is invisible in the heat.** The
 * overview draws up to zoom 4.5, where a screen pixel is 6.9 km, so a cell is
 * 1.6 pixels against the heat's 16 px kernel; at the zoom the map opens on it
 * is a seventh of a pixel. A place alone in its cell keeps its own coordinate.
 * Measured on the development catalogue (19 653 of its places, the cap's read):
 * 9 678 cells at 0.1°, 11 222 at 0.05°, 14 672 at 0.01°.
 *
 * A coarser grid is taken only where the cells would pass `MAX_CELLS`, so the
 * answer stays a fixed size as the catalogue grows, rather than a cut of it.
 * The last grid, one degree, is answered whatever its count: the globe has
 * 64 800 such cells, and to pass `MAX_CELLS` places would have to stand in a
 * third of them.
 */
const OVERVIEW_GRID = [0.1, 0.25, 0.5, 1] as const;

/** The most cells the overview answers at a grid before it takes the next, coarser one. */
const MAX_CELLS = 20000;

/**
 * The most pins the overview reads to make its cells: the work bound the
 * marker cap is for the markers, ten times the catalogue's places of
 * 2026-12-17. Past it the answer says `truncated`, as a marker read does.
 */
const OVERVIEW_ROWS = 250000;

/**
 * A pin's coordinate as a row carries it: a marker's rounded in the database
 * and sent as a number, an overview pin's as it is, since only its cell's mean
 * is sent and rounded (`overviewCells`). Rounding every row cost the overview
 * a third of its time: 135 ms against 85 over the development catalogue's
 * 22 291 pins on 2026-12-17.
 */
function coordinateSql(axis: 'X' | 'Y', column: string, detail: PointsDetail): string {
  if (detail === 'overview') return `ST_${axis}(${column})`;
  return `round(ST_${axis}(${column})::numeric, ${DECIMALS[detail]})::float8`;
}

/** One kind of a place as a row of the pins carries it. */
interface PointKind { kind_id: number; type: string | null; kind_priority?: number }

interface PointRow {
  lng: number;
  lat: number;
  /** The place whose pin the row is: the place itself, or one of a whole's leaves. */
  place_id: number;
  /** Which arm of `PLACE_PIN_ARMS` read the row, on the markers: 0 the place's own pin, 1 a whole's leaves' (ADR-0211). */
  arm?: number;
  experience_id?: number;
  place_name?: string | null;
  experience_name?: string;
  /** The lives the map of Famous people's places names it by (`namingLivesSql`); absent on every other map. */
  naming_lives?: NamingLife[] | null;
  /** One of the casts of a work, whose pin is called by the work. */
  is_cast?: boolean;
  kind_id?: number | null;
  type?: string | null;
  kinds?: PointKind[];
  approximate?: boolean;
}

/**
 * The columns a tier selects from one arm of the pins (`PLACE_PIN_ARMS`).
 *
 * Every row carries the pin's place, and a marker the arm that read it (0, the
 * place's own pin; 1, a whole's leaves' pins), because one place is read by
 * both arms where a part is a place of another kind as well (Seville
 * Cathedral, a place of worship and a part of its World Heritage site), and
 * the answer draws it once (`onePerPlace`). `kindsJoined` says the place's
 * kinds are joined as `wk` (`shownKindsByPlaceSql`) rather than read per row.
 * On the map of one kind a place is called what that kind calls it, so Famous
 * people's places' reads the lives its names are made of; the map of every kind
 * has chosen none and calls a place by its own name.
 */
function selectSql(
  detail: PointsDetail, arm: number, source: PlacePinArm, { kindsJoined, kindId }: { kindsJoined: boolean; kindId: number | null },
): string {
  const at = `${source.pin}.pin`;
  const columns = [
    `${coordinateSql('X', at, detail)} AS lng`,
    `${coordinateSql('Y', at, detail)} AS lat`,
    `${source.pin}.id AS place_id`,
  ];
  if (detail === 'overview') columns.push(`${arm === 0 ? 'NULL::int' : source.placeId} AS whole_id`);
  if (detail === 'markers') {
    columns.push(
      `${arm} AS arm`,
      `${source.placeId} AS experience_id`,
      `${pinNameSql(source.pin, 'e')} AS place_name`,
      'e.name AS experience_name',
      ...(kindId === FAMOUS_PEOPLES_PLACES_KIND_ID ? [`${namingLivesSql('e')} AS naming_lives`] : []),
      'm.kind_id',
      'm.type',
      kindsJoined ? `COALESCE(wk.kinds, '[]'::json) AS kinds` : `${placeShownKindsSql('e', TODAY)} AS kinds`,
      // Whether the source placed it only roughly (#1912), which the pin draws as a ring.
      `${pinRoughSql(source.pin)} IS NOT NULL AS approximate`,
      // A cast is called by its work (ADR-0232 decision 4); only a whole's places can be casts.
      `${arm === 0 ? 'false' : castGroupSql('e.id')} AS is_cast`,
    );
  }
  return columns.join(',\n        ');
}

/**
 * Get the catalogue's reader-visible places
 * GET /api/experiences/points
 *
 * Query params:
 * - kindId: only the places of this kind (optional; absent is every kind at once)
 * - bbox: west,south,east,north (optional; absent is the whole world)
 * - detail: overview (default) or markers
 *
 * What a stranger may read is the place's: some membership of it admitted,
 * passed, standing today and not crowded out of a crowded city
 * (`placeShownSql`, ADR-0172), composed and never spelled; and of a whole, the
 * leaves a reader is shown (`whole_leaves.offered`, the arm's own test).
 */
export async function getWorldPoints(
  { query: q }: { query: z.output<typeof worldPointsQuerySchema> },
): Promise<WorldPointsResponse> {
  const detail: PointsDetail = q.detail;
  const kindId = q.kindId ?? null;
  const box = parseBbox(q.bbox);

  const params: number[] = [];

  // Optional, and absent means every kind rather than none: naming no kind is a
  // picture of the whole catalogue, not a missing scope. Nothing here is scoped
  // by a parameter — a place belongs to the catalogue, not to a lens — so there
  // is no id whose absence could widen the answer past what a reader may see.
  //
  // A place is in the kind by any of its shown memberships, and its pin then
  // carries that kind and that membership's type (ADR-0084, #1245): the
  // Capitoline Museums are an archaeology pin on the Archaeology map. Without a
  // kind the pin is the kind the place is shown under, read for every place at
  // once (`catalogueKindJoinSql`), since this read is the whole catalogue's.
  let kindJoin = catalogueKindJoinSql('e', 'm', 'k', TODAY);
  if (kindId !== null) {
    params.push(kindId);
    kindJoin = kindMembershipJoinSql('e', 'm', 'k', `$${params.length}`, TODAY);
  }
  let inBox: ((source: PlacePinArm) => string) | null = null;
  if (box) {
    const placeholders = {
      west: params.push(box.west),
      south: params.push(box.south),
      east: params.push(box.east),
      north: params.push(box.north),
    };
    inBox = source => bboxIntersectsSql(`${source.pin}.pin`, box, placeholders);
  }

  const whereOf = (source: PlacePinArm) =>
    [source.where, placeShownSql('e', TODAY), ...(inBox ? [inBox(source)] : [])].join('\n        AND ');
  const rowCap = detail === 'overview' ? OVERVIEW_ROWS : MAX_POINTS;
  // A serial site's markers are its parts' pins, each carrying the site's
  // kinds: read once a site, not once a part (#2301).
  const kindsJoined = (wholes: string | undefined) => detail === 'markers' && wholes !== undefined;
  const arm = (source: PlacePinArm): string => `SELECT
        ${selectSql(detail, source.wholes === undefined ? 0 : 1, source, { kindsJoined: kindsJoined(source.wholes), kindId })}
      FROM ${source.from}
      ${kindJoin}
      ${kindsJoined(source.wholes) ? `LEFT JOIN ${shownKindsByPlaceSql(source.wholes!, TODAY)} wk ON wk.experience_id = e.id` : ''}
      WHERE ${whereOf(source)}
      LIMIT ${rowCap + 1}`;
  // Each arm is capped as the read is, and the cap is what keeps the arms out
  // of parallel workers: Postgres runs no subquery with a LIMIT in a worker,
  // and planned without it the overview's two arms went to two workers per
  // request (a Parallel Append under a Gather), whose start-up a client pays
  // and EXPLAIN ANALYZE hides (ADR-0211 has the measurement). The cap never
  // binds an arm before it binds the read.
  if (detail === 'overview') return overviewCells(overPlacePins(arm), params);
  const query = `${overPlacePins(arm)}
      LIMIT ${MAX_POINTS + 1}`;

  // One more than the cap, so hitting it is distinguishable from filling it.
  const { rows } = await pool.query<PointRow>(query, params);
  const truncated = rows.length > MAX_POINTS;
  const points = onePerPlace(rows);
  return toColumns(points.length > MAX_POINTS ? points.slice(0, MAX_POINTS) : points, kindId, truncated);
}

interface CellRow { lng: number; lat: number; weight: number; truncated: boolean }

/**
 * The overview: the pins `pins` reads, one per place, gathered into the cells
 * of the finest grid of `OVERVIEW_GRID` that keeps them under `MAX_CELLS`.
 *
 * A place both arms read is counted once (`GROUP BY place_id`), as
 * `onePerPlace` draws it once among the markers: the heat must not count
 * Seville Cathedral twice. A whole counts once as well, however many places it
 * is seen by (ADR-0333): its own pin, where it has one, and each of its places
 * that is none of its own kind weigh a share, or the hundreds of towers of a Roman frontier would be the densest
 * spot of Europe. The groupings are hashed, never sorted, and the
 * pins are read once a grid; a coarser grid reads them again, which happens
 * only once the catalogue has outgrown the finer one.
 */
async function overviewCells(pins: string, params: number[]): Promise<WorldPointsResponse> {
  let rows: CellRow[] = [];
  for (const cell of OVERVIEW_GRID) {
    ({ rows } = await pool.query<CellRow>(
      `WITH pins AS (${pins}
            LIMIT ${OVERVIEW_ROWS + 1}),
          places AS (SELECT min(lng) AS lng, min(lat) AS lat,
                            CASE WHEN bool_and(whole_id IS NOT NULL) THEN min(whole_id) ELSE place_id END AS counted_as
                       FROM pins GROUP BY place_id),
          wholes AS (SELECT counted_as, count(*) AS seen_by FROM places GROUP BY counted_as HAVING count(*) > 1)
       SELECT round(avg(lng)::numeric, ${DECIMALS.overview})::float8 AS lng,
              round(avg(lat)::numeric, ${DECIMALS.overview})::float8 AS lat,
              round(sum(COALESCE(1.0 / seen_by, 1)), 6)::float8 AS weight,
              (SELECT count(*) FROM pins) > ${OVERVIEW_ROWS} AS truncated
         FROM places LEFT JOIN wholes USING (counted_as)
        GROUP BY floor(lng / ${cell}), floor(lat / ${cell})`,
      params,
    ));
    if (rows.length <= MAX_CELLS) break;
  }
  const count = rows.length;
  const answer: WorldPointsResponse = {
    detail: 'overview',
    count,
    truncated: rows[0]?.truncated ? true : undefined,
    lng: new Array<number>(count),
    lat: new Array<number>(count),
    weight: new Array<number>(count),
  };
  for (let index = 0; index < count; index += 1) {
    answer.lng[index] = rows[index].lng;
    answer.lat[index] = rows[index].lat;
    answer.weight![index] = rows[index].weight;
  }
  return answer;
}

/**
 * Before a row of a place both arms read: the place's own (arm 0) before its
 * whole's, and among two wholes the lower id.
 */
function drawnBefore(a: PointRow, b: PointRow): number {
  return (a.arm ?? 0) - (b.arm ?? 0) || (a.experience_id ?? 0) - (b.experience_id ?? 0);
}

/**
 * One row per place, whichever arms read it.
 *
 * A place both arms read is one pin with every kind of the place: the place's
 * own row is kept, so the pin opens the part's card (Seville Cathedral's, not
 * the site's), with the kinds of every row, which `pointKinds` puts in the
 * kinds' order. A place that is a part of two wholes and shown in no kind of
 * its own is drawn for the whole of the lower id, so the answer is total.
 * Without this the map drew two pins on one spot, and the heat counted it
 * twice.
 *
 * Here rather than in the statement, because a place is rarely read twice:
 * this is one pass that keeps each place where its first row came and sorts
 * only the rows of a place read twice (`docs/tech/performance.md` § One row
 * per point). The overview counts a place once in its statement instead
 * (`overviewCells`).
 */
function onePerPlace(rows: PointRow[]): PointRow[] {
  const at = new Map<number, number>();
  const points: PointRow[] = [];
  const doubled = new Map<number, PointRow[]>();
  for (const row of rows) {
    const index = at.get(row.place_id);
    if (index === undefined) {
      at.set(row.place_id, points.length);
      points.push(row);
    } else {
      const read = doubled.get(index);
      if (read) read.push(row);
      else doubled.set(index, [points[index], row]);
    }
  }
  for (const [index, read] of doubled) {
    read.sort(drawnBefore);
    points[index] = { ...read[0], kinds: read.flatMap(row => row.kinds ?? []) };
  }
  return points;
}

/** One point's entry of `kinds`. */
type WorldPointKinds = NonNullable<WorldPointsResponse['kinds']>[number];

/**
 * Every kind a place is offered in, for a place in more than one, and null for
 * the rest (#1262): the pin of a place in several kinds is split by them and
 * its hover card names them all, while a place in one kind needs nothing past
 * `kindId`, as most do — so the field is mostly nulls, which cost next to
 * nothing on the wire.
 */
function pointKinds(kinds: PointRow['kinds']): WorldPointKinds {
  if (!kinds) return null;
  // A place both arms read carries both rows' kinds (`onePerPlace`): each once,
  // in the kinds' order, as one row's already are.
  const byKind = new Map(kinds.map(kind => [kind.kind_id, kind]));
  if (byKind.size < 2) return null;
  return [...byKind.values()]
    .sort((a, b) => (a.kind_priority ?? 0) - (b.kind_priority ?? 0) || a.kind_id - b.kind_id)
    .map(kind => ({ kindId: kind.kind_id, type: kind.type }));
}

/**
 * The rows as arrays.
 *
 * Built in one pass with the arrays pre-sized, because a marker read answers
 * up to `MAX_POINTS` pins, and an intermediate object per point is exactly the
 * cost the columnar shape was chosen to avoid.
 */
function toColumns(rows: PointRow[], kindId: number | null, truncated = false): WorldPointsResponse {
  const count = rows.length;
  const answer: WorldPointsResponse = {
    detail: 'markers',
    count,
    truncated: truncated ? true : undefined,
    lng: new Array<number>(count),
    lat: new Array<number>(count),
    placeId: new Array<number>(count),
    experienceId: new Array<number>(count),
    name: new Array<string | null>(count),
    experienceName: new Array<string>(count),
    kindId: new Array<number | null>(count),
    type: new Array<string | null>(count),
    kinds: new Array<WorldPointKinds>(count),
    approximate: new Array<boolean>(count),
  };
  for (let index = 0; index < count; index += 1) {
    const row = rows[index];
    answer.lng[index] = row.lng;
    answer.lat[index] = row.lat;
    if (answer.placeId) {
      answer.placeId[index] = row.place_id;
      (answer.experienceId as number[])[index] = row.experience_id as number;
      (answer.name as (string | null)[])[index] = row.place_name ?? null;
      (answer.experienceName as string[])[index] = nameInKind(kindId, row.experience_name as string, row.naming_lives);
      (answer.kindId as (number | null)[])[index] = row.kind_id ?? null;
      (answer.type as (string | null)[])[index] = row.type ?? null;
      (answer.kinds as WorldPointKinds[])[index] = pointKinds(row.kinds);
      if (answer.approximate) answer.approximate[index] = row.approximate === true;
    }
  }
  const casts = rows.filter(row => row.is_cast).map(row => row.place_id);
  if (casts.length > 0) answer.casts = casts;
  return answer;
}
