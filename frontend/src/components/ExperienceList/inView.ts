/**
 * Which experiences the map is currently showing (#553).
 *
 * The list answered a different question from the map: it listed the region
 * alphabetically, so a reader zoomed into Prague read a list running from
 * *Historic Centre of Prague* to *Wikipedia Monument* — 661 objects for Europe,
 * ordered by their initials. This is the join that lets it answer "what is here".
 *
 * It asks the same points the map draws, deliberately. `representablePlaces` is
 * the marker builder's own rule (in-region places, or every place when none of
 * them is in this region), and an object whose places this batch does not hold
 * is drawn at its own coordinate — the stand-in pin. Anything else would let the
 * list hide a pin the reader can see, which is the failure this replaces rather
 * than a smaller version of it.
 *
 * A place standing on its own outline or line is in view, from the zoom it is
 * drawn as that ground, when the ground meets the view (#2782): zoomed to 12
 * near Maun the Okavango Delta's edge crosses the map while its pin stands
 * 100 km away, and a reader there is inside the site. Below that zoom the map
 * draws its pin, which decides.
 *
 * No fetch runs here: the region arrives whole and its locations arrive in one
 * batch, so this is a pass over memory — 3725 locations for Europe, on the order
 * of 0.1 ms. The outlines and lines are those the map read for the same view.
 */

import type { Experience, ExperienceLocation, GroundShape, HeldGround } from '../../api/experiences';
import { isDrawnAsItself } from '@tyr/shared/drawnZoom';
import { representablePlaces } from '../experienceMarkers/buildMarkers';
import { ownPoint } from '../../utils/placePosition';
import { pointInView, type ViewBounds } from '../../utils/viewBounds';

const NO_GROUNDS: Readonly<Record<number, HeldGround>> = {};

/**
 * The ids of the experiences with at least one drawn point inside the view.
 *
 * Any point, not all of them: a serial nomination — the Rock Art of the
 * Mediterranean Basin draws 734 shelters in Europe — is here as soon as one of
 * them is on screen, which is what a planner looking at a city means by "here".
 *
 * The branches are `buildExperienceMarkers`' own, because agreeing with the map
 * is the whole point of this module: a place's own coordinate while the batch
 * holds none of its points, and nothing at all for a whole then, which has no
 * coordinate (#2122) and which no view can leave out, as a missing view leaves
 * out nothing.
 *
 * And the map's hand-over from a pin to its ground (`groundLayers.ts`): a
 * place standing on its outline or line is drawn as one pin at its `pin`, and
 * from the zoom its ground is drawn at, as the ground, so it is in view
 * where that ground meets the view. A whole is drawn by its parts, each part
 * standing on its own ground asked the same way (ADR-0242): the Berlin
 * Modernism Housing Estates are in view where one estate's outline is.
 */
export function experienceIdsInView(
  experiences: Experience[],
  locationsByExperience: Record<number, ExperienceLocation[]>,
  bounds: ViewBounds & { zoom?: number },
  grounds: Readonly<Record<number, HeldGround>> = NO_GROUNDS,
): Set<number> {
  const ids = new Set<number>();
  for (const exp of experiences) {
    if (groundInView(grounds[exp.id], exp, bounds) ?? pointsInView(exp, locationsByExperience, bounds, grounds)) ids.add(exp.id);
  }
  return ids;
}

/**
 * How many points the map marks for `places` in the view, or in the whole region without one: a pin shared by
 * two of them is one, and a place with no coordinate has none. A place of parts stands at each of its parts, so *Seven Sisters* is seven.
 */
export function pointCount(
  places: readonly Experience[], locationsByExperience: Readonly<Record<number, ExperienceLocation[]>>, bounds: ViewBounds | null,
  grounds: Readonly<Record<number, Pick<HeldGround, 'pin'>>> = NO_GROUNDS,
): number {
  const points = new Set<number>();
  const mark = (id: number, at: readonly [number, number] | null) => {
    if (at !== null && (bounds === null || pointInView(at[0], at[1], bounds))) points.add(id);
  };
  for (const place of places) {
    const parts = representablePlaces(locationsByExperience[place.id]);
    if (parts.length === 0) mark(place.id, grounds[place.id]?.pin ?? ownPoint(place));
    for (const part of parts) mark(part.id, grounds[part.id]?.pin ?? [part.longitude, part.latitude]);
  }
  return points.size;
}

/**
 * Whether a place standing on its own ground is in view, as the map draws it:
 * its outline or line from the zoom it is drawn at, once the view's read has
 * brought it, and its pin otherwise. The zoom is read as the map's filters read
 * it (`isDrawnAsItself`). Null for a place drawn by its points.
 */
function groundInView(ground: HeldGround | undefined, exp: Experience, bounds: ViewBounds & { zoom?: number }): boolean | null {
  if (exp.has_parts || !ground) return null;
  return onGroundInView(ground, bounds);
}

/** Whether a ground is in view as the map draws it: its shape from its zoom, its pin below. */
function onGroundInView(ground: HeldGround, bounds: ViewBounds & { zoom?: number }): boolean {
  if (ground.geometry && bounds.zoom != null && isDrawnAsItself(ground.shape_min_zoom, bounds.zoom)) {
    return shapeMeetsView(ground.geometry, bounds);
  }
  return pointInView(ground.pin[0], ground.pin[1], bounds);
}

/**
 * Whether one of the points a place is drawn at is in view, or its own while
 * none is at hand: a part standing on its own ground where that ground is.
 */
function pointsInView(
  exp: Experience, locationsByExperience: Record<number, ExperienceLocation[]>, bounds: ViewBounds & { zoom?: number },
  grounds: Readonly<Record<number, HeldGround>>,
): boolean {
  const places = representablePlaces(locationsByExperience[exp.id]);
  return places.length > 0
    ? places.some(loc => {
      const own = loc.id === exp.id ? undefined : grounds[loc.id];
      return own ? onGroundInView(own, bounds) : pointInView(loc.longitude, loc.latitude, bounds);
    })
    : inViewWithout(ownPoint(exp), bounds);
}

/**
 * Whether an outline or a line meets the view: a segment of it crosses or lies
 * in the view, or the view lies wholly inside an outline. In the box's own
 * frame, as `pointInView` reads it: the box is unwrapped eastwards from its
 * west, wherever MapLibre's unwrapped bounds put it, and the ground, held in
 * [-180, 180], is met there or one world over.
 */
export function shapeMeetsView(shape: GroundShape, b: ViewBounds): boolean {
  const width = b.west <= b.east ? b.east - b.west : b.east + 360 - b.west;
  // A view panned worlds away is the same view: its west is brought into
  // [-180, 180), and the ground is met there or one world west of it. A view
  // as wide as the world holds every longitude, and only its latitudes ask.
  const west = width >= 360 ? -180 : ((((b.west + 180) % 360) + 360) % 360) - 180;
  const east = width >= 360 ? 180 : west + width;
  for (const shift of width >= 360 ? [0] : [0, -360]) {
    const box = { west: west + shift, south: b.south, east: east + shift, north: b.north };
    if (shape.type === 'MultiLineString') {
      if (shape.coordinates.some(line => pathMeetsBox(line, box))) return true;
      continue;
    }
    const centre: [number, number] = [(box.west + box.east) / 2, (box.south + box.north) / 2];
    for (const polygon of shape.coordinates) {
      if (polygon.some(ring => pathMeetsBox(ring, box)) || insidePolygon(centre, polygon)) return true;
    }
  }
  return false;
}

type Box = { west: number; south: number; east: number; north: number };
type Path = ReadonlyArray<ReadonlyArray<number>>;

/** Whether a vertex of the path lies in the box, or a segment of it crosses the box. */
function pathMeetsBox(path: Path, box: Box): boolean {
  for (let i = 0; i < path.length; i++) {
    const [x1, y1] = path[i];
    if (x1 >= box.west && x1 <= box.east && y1 >= box.south && y1 <= box.north) return true;
    if (i + 1 < path.length && segmentCrossesBox(x1, y1, path[i + 1][0], path[i + 1][1], box)) return true;
  }
  return false;
}

/** Liang-Barsky: whether the segment has a stretch inside the box. */
function segmentCrossesBox(x1: number, y1: number, x2: number, y2: number, box: Box): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let from = 0;
  let to = 1;
  const edges: Array<[number, number]> = [[-dx, x1 - box.west], [dx, box.east - x1], [-dy, y1 - box.south], [dy, box.north - y1]];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) from = Math.max(from, t);
    else to = Math.min(to, t);
    if (from > to) return false;
  }
  return true;
}

/** Whether a point lies inside a polygon, its holes left out (even-odd over every ring). */
function insidePolygon([x, y]: [number, number], polygon: ReadonlyArray<Path>): boolean {
  let inside = false;
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** A place none of whose points is at hand: in view at its own coordinate, and always for a whole, which has none. */
function inViewWithout(own: [number, number] | null, bounds: ViewBounds): boolean {
  return own === null || pointInView(own[0], own[1], bounds);
}
