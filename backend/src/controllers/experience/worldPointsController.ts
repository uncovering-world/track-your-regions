/**
 * The catalogue's places across the whole world, before a region is chosen
 * (#910).
 *
 * A world map of a kind is a read of *places*, not of objects: a serial World
 * Heritage site is one row and hundreds of places, and GET /api/experiences
 * answers objects and caps a page at 1000 of them. So this endpoint answers
 * points, and nothing else — it is the map's source, not a list.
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
 * band the layer is a density heatmap, which needs coordinates and nothing
 * else; above it every point is a pin with a name, a kind and a type. Measured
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
import type { WorldPointsResponse } from '../../api/responses/worldPoints.js';
import type { worldPointsQuerySchema } from '../../types/index.js';
import type { PointsDetail } from './worldPointsVocabulary.js';
import { pool } from '../../db/index.js';
import { catalogueKindJoinSql, kindMembershipJoinSql, placeKindsSql, placeShownSql, shownKindsByPlaceSql } from '../../db/membership.js';
import { bboxIntersectsSql, parseBbox } from '../../db/bboxEnvelopes.js';
import { offeredLocationSql, publishedContentSql, standsOnGroundSql } from '../../db/readerPredicates.js';
import { overPlacePoints, pointNameSql, pointRoughSql, type PlacePointArm } from '../../db/placePoints.js';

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
 * The most points one read answers.
 *
 * `bbox` is optional on both tiers — the overview *is* the whole world, and a
 * marker read wide enough to hold every longitude is a state
 * `worldPointsView.ts` can legitimately produce — so without a cap the work per
 * request grows with the catalogue and nothing bounds it. `publicReadLimiter`
 * bounds how often a stranger may ask, not how much each ask costs, and this is
 * the widest anonymous read the product has.
 *
 * 20 000 is more than twice the places the catalogue holds (8 842 on 2026-09-22), so it never fires today
 * and the measured payloads stay the measured payloads. It fires the day the
 * catalogue outgrows the tier design, and when it does the answer says
 * `truncated` rather than quietly drawing a heatmap of part of the world —
 * which is the failure a silent `LIMIT` would cause, since a density picture
 * built from a subset is wrong rather than incomplete.
 */
const MAX_POINTS = 20000;

/** A coordinate as the wire carries it: rounded in the database, sent as a number. */
function coordinateSql(axis: 'X' | 'Y', column: string, detail: PointsDetail): string {
  return `round(ST_${axis}(${column})::numeric, ${DECIMALS[detail]})::float8`;
}

/** One kind of a place as a row of the points carries it. */
interface PointKind { kind_id: number; type: string | null; kind_priority?: number }

interface PointRow {
  lng: number;
  lat: number;
  location_id: number;
  /** The place, where the row is its own point and the place stands on its outline or line: drawn at its pin, once. */
  grounded_place: number | null;
  /** Which arm of `PLACE_POINT_ARMS` read the row, on the markers: 0 the place's own points, 1 a whole's leaves' (ADR-0211). */
  arm?: number;
  experience_id?: number;
  location_name?: string | null;
  experience_name?: string;
  kind_id?: number | null;
  type?: string | null;
  kinds?: PointKind[];
  approximate?: boolean;
}

/**
 * The columns a tier selects from one arm of the points (`PLACE_POINT_ARMS`).
 *
 * Every row carries the point's id, and a marker the arm that read it (0, the
 * place's own points; 1, a whole's leaves' points), because one point is read
 * by both arms where a part is a place of another kind as well (Seville
 * Cathedral, a place of worship and a part of its World Heritage site), and the
 * answer draws it once (`onePerPoint`). `kindsJoined` says the place's kinds
 * are joined as `wk` (`shownKindsByPlaceSql`) rather than read per row.
 */
function selectSql(detail: PointsDetail, arm: number, placeId: string, kindsJoined: boolean): string {
  const at = drawnAtSql(arm);
  const groundedPlace = arm === 0 ? `CASE WHEN ${standsOnGroundSql('e')} THEN ${placeId} END` : 'NULL::int';
  const columns = [
    `${coordinateSql('X', at, detail)} AS lng`,
    `${coordinateSql('Y', at, detail)} AS lat`,
    'el.id AS location_id',
    `${groundedPlace} AS grounded_place`,
  ];
  if (detail === 'markers') {
    columns.push(
      `${arm} AS arm`,
      `${placeId} AS experience_id`,
      `${pointNameSql('el')} AS location_name`,
      'e.name AS experience_name',
      'm.kind_id',
      'm.type',
      kindsJoined ? `COALESCE(wk.kinds, '[]'::json) AS kinds` : `${placeKindsSql('e', true)} AS kinds`,
      // Whether the source placed the point only roughly (#1912), which the pin
      // draws as a ring.
      `${pointRoughSql('el')} IS NOT NULL AS approximate`,
    );
  }
  return columns.join(',\n        ');
}

/**
 * Where an arm's row is drawn. A place standing on its own outline or line is
 * drawn at its pin (ADR-0218 decision 5): the Øresund Bridge on its deck, as a
 * region's map draws it. On the place's own arm only, where `e` is the point's
 * own place; a whole's arm draws its leaves' points.
 */
function drawnAtSql(arm: number): string {
  return arm === 0 ? `CASE WHEN ${standsOnGroundSql('e')} THEN e.pin ELSE el.location END` : 'el.location';
}

/**
 * Everything that must be true of a place before this endpoint draws it.
 *
 * Three questions, in the order `db/readerPredicates.ts` asks them: does the
 * source still offer this point and does it still stand, has anyone looked at
 * it — which is also what hides a point a curator turned down, since a refusal
 * leaves curation_state pending (ADR-0053) — and is some membership of the
 * place admitted, passed, standing today and not crowded out of a crowded city
 * (`placeShownSql`, ADR-0172), the place still standing included.
 *
 * Composed, never spelled: six predicates in this family were each written as a
 * subset of themselves during ADR-0025's review, which is the note
 * `placeOfferedSql` carries and the reason the fragments exist.
 */
function readerGuardsSql(): string {
  return `${offeredLocationSql('el')}
        AND ${publishedContentSql('el')}
        AND ${placeShownSql('e')}`;
}

/**
 * Get the catalogue's reader-visible places
 * GET /api/experiences/points
 *
 * Query params:
 * - kindId: only the places of this kind (optional; absent is every kind at once)
 * - bbox: west,south,east,north (optional; absent is the whole world)
 * - detail: overview (default) or markers
 */
export async function getWorldPoints(
  { query: q }: { query: z.output<typeof worldPointsQuerySchema> },
): Promise<WorldPointsResponse> {
  const detail: PointsDetail = q.detail;
  const kindId = q.kindId ?? null;
  const box = parseBbox(q.bbox);

  const params: number[] = [];
  const conditions = [readerGuardsSql()];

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
  let kindJoin = catalogueKindJoinSql();
  if (kindId !== null) {
    params.push(kindId);
    kindJoin = kindMembershipJoinSql('e', 'm', 'k', `$${params.length}`);
  }
  // The box is asked of where a row is drawn, so a pin on the Øresund Bridge's
  // deck is in the box that shows the deck, whatever the coordinate it gave up.
  let inBox: ((arm: number) => string) | null = null;
  if (box) {
    const placeholders = {
      west: params.push(box.west),
      south: params.push(box.south),
      east: params.push(box.east),
      north: params.push(box.north),
    };
    inBox = arm => bboxIntersectsSql(drawnAtSql(arm), box, placeholders);
  }

  const whereOf = (arm: number) => (inBox ? [...conditions, inBox(arm)] : conditions).join('\n        AND ');
  // A serial site's markers are its parts' points, each carrying the site's
  // kinds: read once a site, not once a point (#2301), since the per-row read
  // asked a site's memberships for each of its parts.
  const kindsJoined = (wholes: string | undefined) => detail === 'markers' && wholes !== undefined;
  const arm = ({ from, placeId, wholes }: PlacePointArm): string => `SELECT
        ${selectSql(detail, wholes === undefined ? 0 : 1, placeId, kindsJoined(wholes))}
      FROM ${from}
      ${kindJoin}
      ${kindsJoined(wholes) ? `LEFT JOIN ${shownKindsByPlaceSql(wholes!)} wk ON wk.experience_id = e.id` : ''}
      WHERE ${whereOf(wholes === undefined ? 0 : 1)}
      LIMIT ${MAX_POINTS + 1}`;
  // Each arm is capped as the read is, and the cap is what keeps the arms out
  // of parallel workers: Postgres runs no subquery with a LIMIT in a worker,
  // and planned without it the overview's two arms went to two workers per
  // request (a Parallel Append under a Gather), whose start-up a client pays
  // and EXPLAIN ANALYZE hides (ADR-0211 has the measurement). The cap never
  // binds an arm before it binds the read.
  const query = `${overPlacePoints(arm)}
      LIMIT ${MAX_POINTS + 1}`;

  // One more than the cap, so hitting it is distinguishable from filling it.
  const { rows } = await pool.query<PointRow>(query, params);
  const truncated = rows.length > MAX_POINTS;
  const points = onePerPoint(rows, detail);
  return toColumns(points.length > MAX_POINTS ? points.slice(0, MAX_POINTS) : points, detail, truncated);
}

/**
 * Before a row of a point both arms read: the place's own (arm 0) before its
 * whole's, and among two wholes the lower id.
 */
function drawnBefore(a: PointRow, b: PointRow): number {
  return (a.arm ?? 0) - (b.arm ?? 0) || (a.experience_id ?? 0) - (b.experience_id ?? 0);
}

/**
 * Every further point of a place standing on its ground, keyed to its first:
 * each is drawn at the place's one pin, so they are one point, and a whole's
 * row of any of them joins that pin, in whatever order the arms stream.
 */
function pinKeys(rows: PointRow[]): Map<number, number> {
  const first = new Map<number, number>();
  const keys = new Map<number, number>();
  for (const row of rows) {
    if (typeof row.grounded_place !== 'number') continue;
    const kept = first.get(row.grounded_place);
    if (kept === undefined) first.set(row.grounded_place, row.location_id);
    else keys.set(row.location_id, kept);
  }
  return keys;
}

/**
 * One row per point, whichever arms read it.
 *
 * A point both arms read is one pin with every kind of the place: the place's
 * own row is kept, so the pin opens the part's card (Seville Cathedral's, not
 * the site's), with the kinds of every row, which `pointKinds` puts in the
 * kinds' order. A place that is a part of two wholes and shown in no kind of
 * its own is drawn for the whole of the lower id, so the answer is total.
 * Without this the map drew two pins on one spot, 101 of them in the Europe box
 * on 2026-11-13, and the heat counted the spot twice.
 *
 * The overview drops a point's second row, whose coordinates are the first's,
 * but for the pin of a place standing on its ground.
 *
 * A place standing on its own outline or line is one row whatever number of
 * points it shows, since each would be drawn at its one pin (`grounded_place`):
 * one pin, as on a region's map, which a whole's row of any of them joins
 * (`pinKeys`), drawn at the pin whichever row came first. Read off a column rather than asked in the
 * statement, where the test of a place's other points cost the whole world's
 * overview a third of its time for a case no place has today.
 *
 * Here rather than in the statement, because a point is rarely read twice (203
 * of the overview's 8 985 rows on 2026-11-14): resolving them in SQL collected
 * the union and sorted it by point, a fifth more time on the overview, where
 * this is one pass that keeps each point where its first row came and sorts
 * only the rows of a point read twice (`docs/tech/performance.md` § One row
 * per point).
 */
function onePerPoint(rows: PointRow[], detail: PointsDetail): PointRow[] {
  const at = new Map<number, number>();
  const points: PointRow[] = [];
  const doubled = new Map<number, PointRow[]>();
  const keys = pinKeys(rows);
  for (const row of rows) {
    const key = keys.get(row.location_id) ?? row.location_id;
    const index = at.get(key);
    if (index === undefined) {
      at.set(key, points.length);
      points.push(row);
    } else if (detail === 'markers') {
      const read = doubled.get(index);
      if (read) read.push(row);
      else doubled.set(index, [points[index], row]);
    } else if (typeof row.grounded_place === 'number') {
      // The overview keeps the pin's coordinates over the point a whole's row
      // read where the place gave it up.
      points[index] = row;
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
  // A point both arms read carries both rows' kinds (`onePerPoint`): each once,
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
 * Built in one pass with the arrays pre-sized, because this is the hot path the
 * whole endpoint exists for: the overview answers every place in the catalogue — thousands of points — on the map's
 * first screen, and an intermediate object per point is exactly the cost the
 * columnar shape was chosen to avoid.
 */
function toColumns(
  rows: PointRow[],
  detail: PointsDetail,
  truncated = false,
): WorldPointsResponse {
  const count = rows.length;
  const answer: WorldPointsResponse = {
    detail,
    count,
    truncated: truncated ? true : undefined,
    lng: new Array<number>(count),
    lat: new Array<number>(count),
  };
  if (detail === 'markers') {
    answer.locationId = new Array<number>(count);
    answer.experienceId = new Array<number>(count);
    answer.name = new Array<string | null>(count);
    answer.experienceName = new Array<string>(count);
    answer.kindId = new Array<number | null>(count);
    answer.type = new Array<string | null>(count);
    answer.kinds = new Array<WorldPointKinds>(count);
    answer.approximate = new Array<boolean>(count);
  }
  for (let index = 0; index < count; index += 1) {
    const row = rows[index];
    answer.lng[index] = row.lng;
    answer.lat[index] = row.lat;
    if (answer.locationId) {
      answer.locationId[index] = row.location_id;
      (answer.experienceId as number[])[index] = row.experience_id as number;
      (answer.name as (string | null)[])[index] = row.location_name ?? null;
      (answer.experienceName as string[])[index] = row.experience_name as string;
      (answer.kindId as (number | null)[])[index] = row.kind_id ?? null;
      (answer.type as (string | null)[])[index] = row.type ?? null;
      (answer.kinds as WorldPointKinds[])[index] = pointKinds(row.kinds);
      if (answer.approximate) answer.approximate[index] = row.approximate === true;
    }
  }
  return answer;
}
