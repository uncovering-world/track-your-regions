/**
 * The world layer's source and layers: a kind's places across the whole world,
 * before any region is chosen (#910).
 *
 * Everything about *how* a place is drawn is the region layer's, spread from
 * `layers.ts` rather than restated — the heatmap's tuned paint, the marker's
 * radius and its cross-fade with the heat.
 * Two point layers on one map that disagreed about any of those would read as
 * two different things being shown. What this file changes is only what has to
 * change when the features come from the catalogue's own endpoint:
 *
 * - the **colour**, which the region layer is handed as a property per marker
 *   and this one derives from the kind and the type (`kindColorExpression`,
 *   generated from the one palette — #814);
 * - the **intensity** of the heat, which is the one number a world of points
 *   cannot share with a region's.
 */

import type { LayerProps } from 'react-map-gl/maplibre';
import type { CircleLayerSpecification } from 'maplibre-gl';
import type { WorldPointKinds, WorldPointsResponse } from '../../api/worldPoints';
import {
  HEATMAP_MAX_ZOOM, heatmapLayer, hoverGlowLayer, hoverRingLayer, markerLayer, markerSplitLayer,
} from './layers';
import { splitPinIconFor } from './scene';
import { experienceColor, kindColorExpression } from '../../utils/kindColors';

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
const LAYER_WORLD_SPLIT = 'world-points-split';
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
export const WORLD_MARKER_LAYERS = [LAYER_WORLD_MARKERS, LAYER_WORLD_SPLIT, LAYER_WORLD_CAPPED] as const;

/** What a layer of this source needs beyond the region layer's own definition. */
const onSource = { source: SOURCE_WORLD_POINTS };

/**
 * The heat, with one number of its own: how hard the ramp is driven.
 *
 * The radius, the palette and the cross-fade are the region layer's, and every
 * reason written beside them there holds here. The **intensity** cannot be,
 * because the two layers are looking at different amounts of world. A region's
 * map is zoomed to that region; this one holds the whole catalogue on one
 * screen — tens of thousands of places (21 081 on 2026-12-17) — and at the region
 * layer's overview value Europe came out as a single flat amber mass from
 * Ireland to the Caucasus, which is the exact failure the note on
 * `heatmap-intensity` next door describes: saturated density cannot be
 * separated by any palette, because every such pixel asks the ramp for the same
 * value.
 *
 * So the overview is driven softer by the factor the density is over by: the
 * values below zoom 5 are set for 21 081 places read as weighted cells (the
 * development catalogue on 2026-12-17, #3100), 2.5 times softer than for the
 * 8 842 places of September 2026, the growth of the catalogue between the two.
 * Looked at on the development catalogue: Italy, the Rhine and eastern Spain
 * each stand apart at zoom 1 and 3. The climb back arrives where the markers do — by the time the heat is fading out at zoom 5 the two
 * layers are drawing the same thing again, and the numbers there have to agree
 * for the fade to look like one handover.
 */
export const worldHeatmapLayer: LayerProps = {
  ...heatmapLayer,
  id: LAYER_WORLD_HEAT,
  ...onSource,
  paint: {
    ...heatmapLayer.paint,
    // An overview point is a cell of places, weighed by how many (#3100); a pin is one.
    'heatmap-weight': ['coalesce', ['get', 'w'], 1],
    'heatmap-intensity': ['interpolate', ['linear'], ['zoom'],
      0, 0.005, 2, 0.02, 3, 0.06, 4, 0.24, HEATMAP_MAX_ZOOM, 3],
  },
};

/**
 * A pin's colours, read off its kind rather than off a `color` property: a disc,
 * or the scene's ring for a point placed only roughly (#1912). A point the
 * overview tier carries has no `approximate`, so it is always a disc there.
 */
const KIND_PIN_COLOURS: NonNullable<CircleLayerSpecification['paint']> = {
  'circle-color': ['case', ['==', ['get', 'approximate'], true], '#ffffff', kindColorExpression()],
  'circle-stroke-color': ['case', ['==', ['get', 'approximate'], true], kindColorExpression(), '#ffffff'],
};

/** One pin per place: a serial site is its parts, never a pin of its own. */
export const worldMarkerLayer: LayerProps = {
  ...markerLayer,
  id: LAYER_WORLD_MARKERS,
  ...onSource,
  paint: { ...markerLayer.paint, ...KIND_PIN_COLOURS },
};

/**
 * The split disc of a place in several kinds, over its plain pin (#1262): the
 * region layer's, on this source. Its image is named by the feature's `icon`,
 * which only a map of every kind gives a point (`worldSplitIconFor`).
 */
export const worldSplitMarkerLayer: LayerProps = {
  ...markerSplitLayer,
  id: LAYER_WORLD_SPLIT,
  ...onSource,
};

/**
 * The split disc a point is drawn with on a map of every kind: one slice per
 * kind of the place, in the kinds' display order, each in its kind's colour for
 * the place's type there (`splitPinIconFor`, the region layer's rule).
 * A map of one kind passes none, so every pin there is that kind's colour.
 */
export function worldSplitIconFor(kinds: NonNullable<WorldPointKinds>): string | undefined {
  return splitPinIconFor(kinds.map(kind => experienceColor(kind.kindId, kind.type)));
}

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
 * so pins drawn from it would be flat dots in the unknown colour that answer no
 * pointer.
 */
export const worldCappedMarkerLayer: LayerProps = {
  ...markerLayer,
  id: LAYER_WORLD_CAPPED,
  ...onSource,
  minzoom: 0,
  paint: {
    ...markerLayer.paint,
    ...KIND_PIN_COLOURS,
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
 *   overview features it would be pins in the unknown colour that answer no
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
    layers.push(worldMarkerLayer, worldSplitMarkerLayer);
  }
  return layers;
}
