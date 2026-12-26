/**
 * What a map asks of a region's outlines and lines, from where it is looking
 * (ADR-0241).
 *
 * **Which zoom.** The whole zoom the map draws at: MapLibre evaluates a zoom in
 * a filter at the tile's whole zoom, which is where a pin gives way to its
 * ground (`groundLayers.ts`), so the read asks for the grounds drawn at that
 * step and no later one. The server cuts each by half a pixel at the next.
 *
 * **How much world.** The viewport, snapped outward as the world layer's is
 * (`boxForViewport`): the snap is both the cache key and the margin, so a short
 * pan lands in the box already read, and a longer one keeps the previous
 * answer drawn while the next is in flight. A view that holds every longitude
 * asks for the world.
 *
 * **When to ask again.** Only when the answer held no longer covers the view:
 * another whole zoom, or a viewport reaching past the box read. The snap step
 * follows the viewport's span, so zooming in from 11.2 to 11.7 builds a new box
 * for the same zoom-11 grounds; asked as it stands, every scroll stop inside a
 * zoom would spend a public read on outlines already drawn.
 */

import type { GroundsQuery } from '../../api/experiences';
import { boxForViewport, type ViewportBounds } from './worldPointsView';

const THE_WORLD: GroundsQuery['box'] = { west: -180, south: -90, east: 180, north: 90 };

/** The question a view asks. */
export function groundsQueryForView(zoom: number, bounds: ViewportBounds): GroundsQuery {
  return { zoom: Math.max(0, Math.floor(zoom)), box: boxForViewport(bounds) ?? THE_WORLD };
}

/** How far east of `from` a longitude lies, in [0, 360). */
function eastOf(from: number, longitude: number): number {
  return (((longitude - from) % 360) + 360) % 360;
}

/** A box's width in degrees of longitude: a crossing box wraps, the world's is 360. */
function widthOf(box: GroundsQuery['box']): number {
  return box.east >= box.west ? box.east - box.west : box.east - box.west + 360;
}

/** Room for floating error in a box snapped and wrapped from the same view. */
const SLACK = 1e-9;

/**
 * The question a view is asked by, given the one held: the held one while it
 * answers the view, a fresh one otherwise. The map's read and the list's
 * in-view test both ask by it, so the cache answers both (#2782).
 */
export function questionForView(held: GroundsQuery | null, zoom: number, bounds: ViewportBounds): GroundsQuery {
  return held && heldQuestionCovers(held, zoom, bounds) ? held : groundsQueryForView(zoom, bounds);
}

/**
 * Whether the question held answers a view: the same whole zoom, and a box
 * holding the whole viewport.
 */
export function heldQuestionCovers(held: GroundsQuery, zoom: number, bounds: ViewportBounds): boolean {
  return held.zoom === groundsQueryForView(zoom, bounds).zoom && boxCovers(held.box, bounds);
}

/** Whether a box holds the whole viewport, across the antimeridian too. */
export function boxCovers(box: GroundsQuery['box'], bounds: ViewportBounds): boolean {
  if (bounds.south < box.south - SLACK || bounds.north > box.north + SLACK) return false;
  const viewWidth = bounds.east - bounds.west;
  const heldWidth = widthOf(box);
  if (viewWidth >= 360) return heldWidth >= 360;
  const offset = eastOf(box.west, bounds.west);
  return (offset <= SLACK || offset >= 360 - SLACK ? 0 : offset) + viewWidth <= heldWidth + SLACK;
}
