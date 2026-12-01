import { distanceMeters, LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
// Which regions a move changes, as the review queue reads them (#2203).
import type { RegionCrossing } from '../api/reviewQueue';

/**
 * How far a pin moved, and which way — the one rule for a sentence about a
 * moved coordinate.
 *
 * Written in `fieldMeaning.tsx` for the queue's coordinate rows and moved here
 * when the correction dialog needed the same sentence: that dialog opens from
 * the review page, the object screen and the map, and `components/shared/`
 * must not import a feature folder to say "1.6 km east". The distance and
 * `LOCATION_UNCHANGED_METERS` are the server's own (`@tyr/shared/moves`), which
 * is what decided a row was a move at all, and the regions a move changes are
 * the review queue's (`RegionCrossing`).
 */

export interface Coordinate {
  lon: number;
  lat: number;
}

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

function isCoordinate(value: unknown): value is Coordinate {
  return typeof value === 'object' && value !== null
    && typeof (value as Coordinate).lon === 'number'
    && typeof (value as Coordinate).lat === 'number';
}

/**
 * Great-circle distance, the bearing it was on and that bearing's compass point, or null
 * where either side is not a coordinate. The bearing is degrees clockwise from north, at
 * the point the move starts from — what an arrow drawn on a map is turned by.
 */
export function movedBy(before: unknown, after: unknown): { meters: number; heading: string; degrees: number } | null {
  if (!isCoordinate(before) || !isCoordinate(after)) return null;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const φ1 = toRad(before.lat); const φ2 = toRad(after.lat);
  const dλ = toRad(after.lon - before.lon);
  const meters = distanceMeters(before.lon, before.lat, after.lon, after.lat);
  // The compass point is the web's alone: the server decides a move, and the
  // sentence says which way it went.
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  const degrees = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const points = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return { meters, heading: points[Math.round(degrees / 45) % 8], degrees };
}

export function distanceLabel(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${number.format(Math.round(meters / 100) / 10)} km`;
}

/** "1.6 km east" — the move as a phrase, for a sentence that supplies its own verb. */
export function moveLabel(before: unknown, after: unknown): string | null {
  const move = movedBy(before, after);
  return move ? `${distanceLabel(move.meters)} ${move.heading}` : null;
}

/**
 * Which regions a move changes, said only where it changes one (#2203): a
 * warning on every long move was read past on the moves it was for. On
 * 2026-11-02, 31 of the 34 open held moves over a kilometre stayed in their
 * Administrative region; Comoé National Park's left Savanes for Zanzan. The
 * crossings are the review queue's, one per hierarchy where its placement puts
 * the two points in no common region; the first is named and the others counted.
 */
function crossing(crossings: readonly RegionCrossing[] | undefined): string {
  const first = crossings?.[0];
  if (!first) return '';
  const others = crossings!.length - 1;
  const noun = others === 1 ? 'hierarchy' : 'hierarchies';
  const more = others > 0 ? ` and ${others} other ${noun}` : '';
  const where = first.worldView + more;
  if (first.from && first.to) return ` It leaves ${first.from} for ${first.to} in ${where}. Check the pin.`;
  if (first.to) return ` It enters ${first.to} in ${where} from outside every region. Check the pin.`;
  return ` It leaves ${first.from} in ${where} for outside every region. Check the pin.`;
}

/**
 * The sentence under a moved coordinate: how far from the current point and
 * which way, and, where the review queue says it changes a hierarchy's region,
 * which one: "27.9 km east of the current point. It leaves Savanes for Zanzan
 * in Administrative. Check the pin."
 */
export function describeMove(before: unknown, after: unknown, crossings?: readonly RegionCrossing[]): string | null {
  const move = movedBy(before, after);
  if (!move) return null;
  return `${distanceLabel(move.meters)} ${move.heading} of the current point.${crossing(crossings)}`;
}

/**
 * The sentence under a coordinate a source proposes: the move, or, within
 * `LOCATION_UNCHANGED_METERS`, the same place written again, which the server
 * pairs as one point (ADR-0027) and the queue never words as a move. The
 * Genbaku Dome's held "Moved 0 m south" was a point 5 cm from the one it named
 * (#1846). A curator's own correction keeps `describeMove`: a pin they drag
 * five metres did move.
 */
export function describeProposedMove(before: unknown, after: unknown, crossings?: readonly RegionCrossing[]): string | null {
  const move = movedBy(before, after);
  if (move && move.meters <= LOCATION_UNCHANGED_METERS) {
    return `Not a move: the source writes the same place again, within ${LOCATION_UNCHANGED_METERS} m.`;
  }
  return describeMove(before, after, crossings);
}

/**
 * How many degrees of longitude a move covers, the short way round: -1 from
 * 179.5 to -179.5, never 359.
 *
 * A move is two points, and the way between them is the one its distance and
 * its bearing are already measured along (`movedBy`) — so the line drawn for it
 * and the camera centred on it take that way too. This is not the rule that
 * tells a region crossing the antimeridian from a global one (`focusFromGeoJson`,
 * `utils/mapUtils.ts`): that rule measures a shape's extent, and two points have
 * a path, not an extent.
 */
export function shortWayLongitudeDelta(before: Coordinate, after: Coordinate): number {
  return ((after.lon - before.lon + 540) % 360) - 180;
}

/** MapLibre's ground resolution at zoom 0 on the equator, in metres per CSS pixel (512 px tiles). */
const METERS_PER_PIXEL_AT_ZOOM_0 = 78271.517;
/** How much of the map a move should span: wide enough to read, with its surroundings around it. */
const MOVE_SPAN_PIXELS = 260;

/**
 * The camera that shows a move: centred between the two points, at the zoom where the
 * move spans a readable part of the map.
 *
 * Derived from the great-circle distance rather than by fitting a box, because the
 * question is scale and not extent: a region-sized frame stops at the zoom a region
 * needs, where a 158 m correction — Ephesus, run 146 — is five pixels and two markers
 * drawn on top of each other. The floor keeps a move across a continent on one screen,
 * and the ceiling is the basemap's last useful level. The midpoint takes the short way
 * round, so a move across the antimeridian is centred on it and not on Greenwich.
 */
export function moveView(before: Coordinate, after: Coordinate): { longitude: number; latitude: number; zoom: number } {
  const longitude = ((before.lon + shortWayLongitudeDelta(before, after) / 2 + 540) % 360) - 180;
  const latitude = (before.lat + after.lat) / 2;
  const meters = Math.max(distanceMeters(before.lon, before.lat, after.lon, after.lat), 1);
  const zoom = Math.log2((METERS_PER_PIXEL_AT_ZOOM_0 * Math.cos((latitude * Math.PI) / 180) * MOVE_SPAN_PIXELS) / meters);
  return { longitude, latitude, zoom: Math.min(17, Math.max(1, zoom)) };
}
