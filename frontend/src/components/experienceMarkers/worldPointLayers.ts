/**
 * The world layer's source and layers: a kind's places across the whole world,
 * before any region is chosen (#910).
 *
 * Everything about *how* a place is drawn is the region layer's, spread from
 * `layers.ts` rather than restated — the heatmap's tuned paint, the marker's
 * radius and its cross-fade with the heat.
 * Two point layers on one map that disagreed about any of those would read as
 * two different things being shown.
 */

import type { LayerProps } from 'react-map-gl/maplibre';
import type { WorldPointsResponse } from '../../api/worldPoints';
import {
  heatmapLayer, hoverGlowLayer, hoverRingLayer, markerLayer,
} from './layers';

/** The map source the world layer's points are attached as. */
export const SOURCE_WORLD_POINTS = 'world-points';

/** The hover ring's own source — the region layer's is not mounted at world level. */
export const SOURCE_WORLD_HOVER = 'world-hover';

/**
 * And its two layers, the region ring's paint over that source.
 *
 * Ids of their own rather than the region layer's, although the two are never
 * mounted together: a duplicate layer id is a MapLibre error at add time, and
 * "they cannot both be on screen" is a fact about this app that the style does
 * not know.
 */
export const worldHoverGlowLayer: LayerProps = {
  ...hoverGlowLayer, id: 'world-hover-glow', source: SOURCE_WORLD_HOVER,
};
export const worldHoverRingLayer: LayerProps = {
  ...hoverRingLayer, id: 'world-hover-ring', source: SOURCE_WORLD_HOVER,
};

const LAYER_WORLD_HEAT = 'world-points-heat';
const LAYER_WORLD_MARKERS = 'world-points-markers';
const LAYER_WORLD_CAPPED = 'world-points-capped';

/**
 * Every layer a world pin can be drawn by, queried together: a capped read's
 * pins are pins.
 *
 * **This list is what answers a pointer, so a drawable pin layer missing from
 * it is a pin that cannot be hovered and a click that falls through to the
 * region underneath** — `useWorldPointInteractions` and `useMapInteractions`
 * both filter it, and the second returns false when nothing in it is drawn,
 * which is what lets a click reach the map. The capped layer was added without
 * being listed here, and in the truncated state it is the *only* visible pin
 * layer, so every pin on that map would have selected a division instead of
 * opening a place.
 *
 * Listing a layer the style does not currently hold costs nothing: both callers
 * ask `map.getLayer` per event, which is what the pin layers coming and going
 * with the tier already requires. So the rule is to list every pin layer this
 * module can produce, drawn or not.
 */
export const WORLD_MARKER_LAYERS = [LAYER_WORLD_MARKERS, LAYER_WORLD_CAPPED] as const;

/** What a layer of this source needs beyond the region layer's own definition. */
const onSource = { source: SOURCE_WORLD_POINTS };

/** The heat of the whole catalogue, the region layer's own: a step means as many places on either map. */
export const worldHeatmapLayer: LayerProps = { ...heatmapLayer, id: LAYER_WORLD_HEAT, ...onSource };

/** One pin per place: a serial site is its parts, never a pin of its own. */
export const worldMarkerLayer: LayerProps = {
  ...markerLayer,
  id: LAYER_WORLD_MARKERS,
  ...onSource,
};

/**
 * The pins, at every zoom, for a marker read the endpoint had to cap.
 *
 * The heat is the thing that lies about a truncated set — it would show the
 * catalogue as thinner exactly where it is thickest — so the layer drops it and
 * draws the places themselves instead. Each one is a true statement about
 * somewhere a traveller can go, whether or not others were left out; a density
 * is not.
 *
 * It needs a definition of its own rather than the marker layer above because
 * that one starts at `MARKER_FADE_START` and fades in across the band, and a
 * boxed marker read can be drawn just below it while the next answer is on its
 * way. Every point it draws carries identity, so it behaves as a pin: hover,
 * name, card.
 *
 * Never for the overview (#3100): the overview answers cells of a grid that
 * stays a fixed size as the catalogue grows, and its points carry no identity,
 * so pins drawn from it would be colourless dots that answer no pointer.
 */
export const worldCappedMarkerLayer: LayerProps = {
  ...markerLayer,
  id: LAYER_WORLD_CAPPED,
  ...onSource,
  minzoom: 0,
  paint: {
    ...markerLayer.paint,
    // Flat rather than the band's ramp: below the band that ramp is zero, which
    // is exactly the blankness this layer exists to avoid.
    'circle-opacity': 0.85,
    'circle-stroke-opacity': 0.85,
  },
};

/** What an answer's own shape says about it, which is all these layers need. */
export type DrawableAnswer = Pick<WorldPointsResponse, 'detail' | 'truncated'>;

/**
 * The layers an answer can actually be drawn through.
 *
 * Chosen from the **answer's** own shape rather than from the question being
 * asked, and that difference is the whole of this function. Crossing the fade
 * band changes the tier and the box together, so for one round trip the answer
 * in hand is the previous tier's. Discarding it there — the first fix for that
 * mismatch — unmounted every layer at each upward crossing, which turned the
 * band's cross-fade into a hard cutoff and paid the style churn the mount gate
 * exists to avoid, per crossing rather than once per load. Drawing it through
 * the layers its own shape supports keeps both.
 *
 * The rule underneath is a difference between the two tiers, not a preference:
 *
 * - **The heat can draw either tier**, because density needs only coordinates,
 *   and both tiers carry those. A boxed markers answer feeding the heat inside
 *   the band draws density for the viewport and its margin, which is the whole
 *   of what is on screen.
 * - **A pin can only draw the markers tier**, because a pin is a claim about a
 *   named place and the overview carries no identity, only its cell's weight. Mounted against
 *   overview features it would be colourless pins that answer no
 *   pointer — which is the state the capped layer had to be taught to avoid.
 * - **A capped marker read replaces the heat with its own pins**, for the
 *   reason that layer's docblock gives. The overview always draws the heat.
 */
export function worldLayersFor(answer: DrawableAnswer | undefined): LayerProps[] {
  if (!answer) return [];
  const layers: LayerProps[] = [
    answer.truncated && answer.detail === 'markers' ? worldCappedMarkerLayer : worldHeatmapLayer,
  ];
  if (answer.detail === 'markers') {
    layers.push(worldMarkerLayer);
  }
  return layers;
}
