/**
 * Which region of each hierarchy a moved point leaves and enters (#2203).
 *
 * A move changes what a reader sees in a hierarchy where it places the place in
 * other regions, so that is what a card names: both points are placed by the
 * run's own placement (`regionsHoldingPoints`, `regionAssignmentService.ts`,
 * ADR-0054) in every public world view with geometry, and a world view where
 * the two share no region is a crossing, named by the smallest region holding
 * each point; one where only one of them is placed at all is a move out of its
 * regions or into them.
 *
 * One statement per page: every coordinate move on the page's cards — the
 * object's own and its parts' held or conflicted coordinate — is looked up at
 * once, after the cards are
 * built, and the answer is written onto each move.
 *
 * The object's own proposed coordinate is also named, so its card can say
 * where it would go (#2650), and its current one, so the card says where it
 * stands now the same way (#2703): the nearest place of the catalogue within 500 m,
 * else the smallest region holding it in the first public world view by id
 * (`regionsHoldingPoints` answers view by view, smallest region first). Read from the catalogue alone, with no
 * outside call: Aqua Virgo's proposed point, at the aqueduct's source, is named
 * by what the catalogue holds there.
 */

import { pool } from '../../db/index.js';
import { placeOfferedSql } from '../../db/membership.js';
import { madeOfSql, withWholesSql } from '../../db/placeWholes.js';
import { hasPinSql, partOfferedSql } from '../../db/readerPredicates.js';
import { regionsHoldingPoints } from '../../services/sync/regionAssignmentService.js';
import type { PlaceNear, RegionCrossing, ReviewQueueItem } from '../../api/responses/reviewQueue.js';

/** How near a place of the catalogue has to be to name a point. */
const NEAR_METRES = 500;

interface Point { lon: number; lat: number }

function pointOf(value: unknown): Point | null {
  const point = value as { lon?: unknown; lat?: unknown } | null;
  if (!point || typeof point !== 'object') return null;
  if (typeof point.lon !== 'number' || typeof point.lat !== 'number') return null;
  return Number.isFinite(point.lon) && Number.isFinite(point.lat) ? { lon: point.lon, lat: point.lat } : null;
}

/** What a move's crossings are written onto: a coordinate field, the place's own or a part's line. */
type MoveHolder = { regionCrossings?: RegionCrossing[]; proposedNear?: PlaceNear | null; currentNear?: PlaceNear | null };

interface Move {
  holder: MoveHolder;
  from: Point;
  to: Point;
  /** The place whose own coordinate moves, where the card names where it stands and where it would go. */
  named?: number;
}

/** Every coordinate move on the cards, with its two points. */
function movesOf(items: readonly ReviewQueueItem[]): Move[] {
  const ofFields = items.flatMap(item => [
    ...(item.proposed ?? []).map(field => ({ field, named: item.id as number | undefined })),
    ...(item.proposed_parts ?? []).flatMap(part => part.fields).map(field => ({ field, named: undefined })),
  ]).flatMap(({ field, named }) => {
    if (field.field !== 'location') return [];
    const from = pointOf(field.old);
    const to = pointOf(field.new);
    return from && to ? [{ holder: field as MoveHolder, from, to, named }] : [];
  });
  return ofFields;
}

type Placed = Awaited<ReturnType<typeof regionsHoldingPoints>>[number];

/** The crossings of one move: a world view per entry, in world-view order, where the two points share no region; each side's hits come smallest region first. */
function crossingsOf(from: readonly Placed[], to: readonly Placed[]): RegionCrossing[] {
  const views = new Map<number, string>();
  for (const hit of [...from, ...to]) views.set(hit.worldViewId, hit.worldView);
  return [...views].sort(([a], [b]) => a - b).flatMap(([view, name]) => {
    const a = from.filter(hit => hit.worldViewId === view);
    const b = to.filter(hit => hit.worldViewId === view);
    if (a.some(hit => b.some(other => other.regionId === hit.regionId))) return [];
    return [{ worldView: name, from: a[0]?.region ?? null, to: b[0]?.region ?? null }];
  });
}

/**
 * The nearest place of the catalogue a reader is shown within `NEAR_METRES` of
 * each point, by the point's id, neither the moving place nor a whole or part
 * of it. A place is found by its pin (ADR-0218 decision 5), as the short-move
 * rule finds the place a move lands at (`shortMovePassesSql`).
 */
async function placesNear(points: ReadonlyArray<{ id: number; place: number } & Point>): Promise<Map<number, string>> {
  if (points.length === 0) return new Map();
  const { rows } = await pool.query<{ id: number; name: string }>(
    `SELECT p.id, near.name
       FROM unnest($1::int[], $2::float8[], $3::float8[], $4::int[]) AS p(id, lon, lat, place)
       CROSS JOIN LATERAL (SELECT ST_SetSRID(ST_MakePoint(p.lon, p.lat), 4326) AS at) pt
       CROSS JOIN LATERAL (
         SELECT other.name FROM experiences other
          WHERE ${hasPinSql('other')} AND other.pin && ST_Expand(pt.at, 0.02)
            AND ST_DWithin(other.pin::geography, pt.at::geography, ${NEAR_METRES})
            AND other.id <> ALL(${madeOfSql(withWholesSql('ARRAY[p.place]::int[]'))})
            AND other.merged_into_id IS NULL
            AND (${placeOfferedSql('other')} OR ${partOfferedSql('other')})
          ORDER BY ST_Distance(other.pin::geography, pt.at::geography), other.id
          LIMIT 1) near`,
    [points.map(p => p.id), points.map(p => p.lon), points.map(p => p.lat), points.map(p => p.place)],
  );
  return new Map(rows.map(row => [row.id, row.name]));
}

/**
 * Writes `regionCrossings` onto every coordinate move of these cards: each
 * world view where the move places the place in other regions, or out of or
 * into its regions at all. Empty where the move keeps its regions. The
 * object's own move is also named where it stands (`currentNear`) and where
 * it would go (`proposedNear`).
 */
export async function attachRegionCrossings(items: readonly ReviewQueueItem[]): Promise<void> {
  const moves = movesOf(items);
  if (moves.length === 0) return;
  const placed = await regionsHoldingPoints(moves.flatMap((move, k) => [
    { id: 2 * k + 1, ...move.from },
    { id: 2 * k + 2, ...move.to },
  ]));
  const hitsAt = (id: number) => placed.filter(hit => hit.pointId === id);
  const near = await placesNear(moves.flatMap((move, k) => (move.named === undefined ? [] : [
    { id: 2 * k + 1, place: move.named, ...move.from },
    { id: 2 * k + 2, place: move.named, ...move.to },
  ])));
  const named = (id: number): PlaceNear | null => {
    const place = near.get(id);
    if (place) return { name: place, what: 'place' };
    const region = hitsAt(id)[0]?.region;
    return region ? { name: region, what: 'region' } : null;
  };
  moves.forEach((move, k) => {
    move.holder.regionCrossings = crossingsOf(hitsAt(2 * k + 1), hitsAt(2 * k + 2));
    if (move.named === undefined) return;
    move.holder.currentNear = named(2 * k + 1);
    move.holder.proposedNear = named(2 * k + 2);
  });
}

/**
 * Names the region of each site a held list of past positions holds, and of
 * where the place stands today (#2893): the Arch of Neutrality's old site and
 * its site today both in Ashgabat, the Temple of Taffeh's in Egypt and in the
 * Netherlands. The smallest region of the first public world view that holds
 * the point, as a coordinate move names its regions.
 */
export async function attachPastSiteRegions(items: readonly ReviewQueueItem[]): Promise<void> {
  const sites = items.flatMap((item) => {
    const held = item.held_period;
    if (!held) return [];
    return [...(held.today ? [held.today] : []), ...held.proposed.flatMap((period) => (period.at ? [period.at] : [])),
      ...held.current.flatMap((period) => (period.at ? [period.at] : []))];
  });
  if (sites.length === 0) return;
  const placed = await regionsHoldingPoints(sites.map((site, k) => ({ id: k + 1, lon: site.longitude, lat: site.latitude })));
  // The hits come view by view in view order, each point's smallest region first.
  sites.forEach((site, k) => {
    site.region = placed.find((hit) => hit.pointId === k + 1)?.region ?? null;
  });
}
