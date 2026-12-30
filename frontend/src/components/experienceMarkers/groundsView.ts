/**
 * What a map asks of a region's outlines and lines, from where it is looking
 * (ADR-0241, ADR-0330).
 *
 * **Which zoom.** The one the map may draw up to before it asks again, so that
 * an outline is in hand when its dot gives way to it, during the movement too: a
 * whole zoom at least past the view and two at most. The first view of all asks
 * for what is drawn in it and no more, since the outlines two zooms into a
 * continent are weight that a reader who only reads its list needs nothing of;
 * the first zoom asks ahead as it starts. The server cuts each
 * outline by half a pixel at the zoom asked.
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
 * for the same grounds; asked as it stands, every scroll stop inside a zoom
 * would spend a public read on outlines already in hand.
 */

import type { GroundsQuery } from '../../api/experiences';
import { drawnZoom } from '@tyr/shared/drawnZoom';
import { boxForViewport, type ViewportBounds } from './worldPointsView';

const THE_WORLD: GroundsQuery['box'] = { west: -180, south: -90, east: 180, north: 90 };

/** The finest zoom the read takes. */
const FINEST = 24;
const aheadOfZoom = (zoom: number) => Math.min(FINEST, Math.floor(Math.max(0, zoom)) + 2);
const boxOf = (bounds: ViewportBounds) => boxForViewport(bounds) ?? THE_WORLD;

/** The question a map holds, and whether it reaches past what its view draws. */
export interface AskedGrounds { question: GroundsQuery; isAhead: boolean }

/** What a view asks before the reader has moved the map: the grounds drawn in it. */
export function askForOpening(zoom: number, bounds: ViewportBounds): AskedGrounds {
  return { question: { zoom: Math.min(FINEST, drawnZoom(zoom)), box: boxOf(bounds) }, isAhead: false };
}

/** The question held, asked past its view: what the map asks as a zoom starts. */
export function askAhead(held: AskedGrounds): AskedGrounds {
  return held.isAhead ? held : { question: { ...held.question, zoom: aheadOfZoom(held.question.zoom) }, isAhead: true };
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
 * in-view test both ask by it, so the cache answers both (#2782): the list,
 * which hears of a view only once it rests, comes to the question the map asked
 * as the zoom started.
 */
export function askForView(held: AskedGrounds | null, zoom: number, bounds: ViewportBounds): AskedGrounds {
  if (!held) return askForOpening(zoom, bounds);
  if (!held.isAhead && held.question.zoom === drawnZoom(zoom) && boxCovers(held.question.box, bounds)) return held;
  const ahead = askAhead(held);
  return ahead.question.zoom === aheadOfZoom(zoom) && boxCovers(ahead.question.box, bounds)
    ? ahead
    : { question: { zoom: aheadOfZoom(zoom), box: boxOf(bounds) }, isAhead: true };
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
