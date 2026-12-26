/**
 * The sources, layers and zoom thresholds Map Mode's experience layer is made of.
 *
 * Split out of `ExperienceMarkers` under the 800-line rule in
 * `docs/tech/development-guide.md`: these are declarations, and the component
 * that reads them is behaviour. Each paint property here is set against a
 * specific failure, and those reasons are kept with the property rather than in
 * the component, so a future edit meets them where the value is.
 *
 * The pin, the highlight and the hover ring are not declared here
 * but in `scene.ts`, which Discover draws from as well (#1132). What this file
 * adds to them is Map mode's own: the heatmap they cross-fade with. The extent
 * outline is Map mode's alone and stays here whole.
 */

import type { LayerProps } from 'react-map-gl/maplibre';
import type { ExpressionSpecification } from 'maplibre-gl';
import { MAP } from '../../theme/tokens';
import {
  SCENE_SOURCES, EMPTY_FC,
  sceneMarkerLayer, sceneSplitMarkerLayer,
  sceneHoverGlowLayer, sceneHoverRingLayer, sceneHighlightRingLayer, sceneHighlightPointLayer,
} from './scene';

// What the rest of Map mode imports from here, declared once in the scene.
export {
  EMPTY_FC, buildPointHoverData, buildPointsHoverData,
  LAYER_MARKERS, MARKER_LAYERS, LAYER_HIGHLIGHT_POINT,
} from './scene';

/**
 * The three shapes of layer this file declares, named so that a definition can
 * be *spread* into another one. `LayerProps` is a union over every layer type,
 * and spreading a value typed as the union loses the discriminant, so the world
 * layer — which is these layers over its own GeoJSON source (`worldPointLayers.ts`) —
 * could not be built from them without restating their paint.
 */
type CircleLayerProps = Extract<LayerProps, { type: 'circle' }>;
type HeatmapLayerProps = Extract<LayerProps, { type: 'heatmap' }>;
type SymbolLayerProps = Extract<LayerProps, { type: 'symbol' }>;

export const SOURCE_MARKERS = SCENE_SOURCES.markers;
const LAYER_HEAT = 'exp-heatmap';
/** The heat's own points: every place of the region, also one the list has no row for (`heatFeatures`). */
export const SOURCE_HEAT = 'exp-heat';
/**
 * Below this, density; from it, individual markers.
 *
 * Exported because the world layer draws the same two ways at the same two
 * zooms (#910): `worldPointsView.ts` reads `MARKER_FADE_START` to decide which
 * of the endpoint's two tiers to ask for, so the read that carries names is in
 * hand by the time the first pin fades in. Nothing in the backend reads these
 * constants — the first build of that layer was a tile function that did, and
 * ADR-0061 chose against it.
 */
export const HEATMAP_MAX_ZOOM = 5;

/**
 * Where the markers start fading in — the same zoom at which the heat starts
 * fading out, so the two cross instead of one ending where the other begins.
 *
 * `minzoom` alone cannot do this. It is a hard cutoff: MapLibre applies no
 * cross-fade to circle or symbol layers at a zoom bound, so markers pinned to
 * HEATMAP_MAX_ZOOM appeared at exactly z5 while the heat had already ramped to
 * nothing over the half level below it. At z4.9 that left heat at ~0.17 and no
 * markers at all — a one-sided fade with a dip in it. Both layers now span the
 * band and ramp their opacity across it in opposite directions.
 */
export const MARKER_FADE_START = HEATMAP_MAX_ZOOM - 0.5;

export const SOURCE_HIGHLIGHT = SCENE_SOURCES.highlight;
export const SOURCE_HOVER = SCENE_SOURCES.hover;

/**
 * The outline of the place the reader is looking at, where the catalogue has
 * one: an archaeology site's excavation boundary as OpenStreetMap drew it
 * (ADR-0059). One place at a time — whichever is hovered, else whichever is
 * selected — because it answers the question "how big is this, on the ground",
 * and a map of every outline at once is a different feature (a tile layer,
 * waiting on #755).
 */
export const SOURCE_EXTENT = 'exp-extent';

/**
 * The extent source's payload: one feature carrying the colour its pin is drawn
 * in, so the outline and the marker read as the same object.
 *
 * The colour rides on the feature rather than on the layer for the reason the
 * markers' does (#814): a paint expression keyed on a literal hangs a kind's
 * colour on a value some other kind also carries, and the same object then
 * reads two colours depending on where you look at it.
 */
export function buildExtentData(
  boundary: GeoJSON.Geometry | null | undefined,
  color: string,
): GeoJSON.FeatureCollection {
  if (!boundary) return EMPTY_FC;
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: boundary, properties: { color } }],
  };
}

// ── Layer style definitions ──

/**
 * The density's steps, in places standing on one spot: a colour starts where
 * the heat is as strong as this many would make it. Each step is twice the one
 * before, so a lone chapel, a town and Rome stand on different steps, which an
 * even ramp cannot do: it gives most of its colours to the densest city.
 */
const HEAT_STEPS = [0.8, 2, 4, 8, 16, 32] as const;
const HEAT_FULL = HEAT_STEPS[HEAT_STEPS.length - 1];

/** The most one point of weight 1 adds to the heat at intensity 1: the top of MapLibre's kernel. */
const KERNEL_TOP = 0.3989422804014327;

const steps = (colours: readonly string[]) => ['step', ['heatmap-density'], 'rgba(0, 0, 0, 0)',
  // A little under its own density, so that a rounding of the texture does not take the last step away.
  ...colours.flatMap((colour, i) => [(HEAT_STEPS[i] / HEAT_FULL) * 0.97, colour])] as unknown as ExpressionSpecification;

const HEAT = { light: steps(MAP.light.heat), dark: steps(MAP.dark.heat) };

/** As many places as may be counted in full on the map of the whole world, before their heats run together. */
const FULL_FROM_AFAR = 1250;

/**
 * How strongly a place counts. From zoom 3.6 a step means what `HEAT_STEPS`
 * says. Farther out a pixel holds four times the ground a level, so a place is
 * thinned, or a whole continent stands on the last step. How far it is thinned
 * goes by how many places the heat holds: counted as every kind at once is,
 * the world's art museums left an empty map.
 */
const heatIntensity = (places: number) => ['interpolate', ['exponential', 2], ['zoom'],
  0, Math.min(1, FULL_FROM_AFAR / Math.max(places, 1)) / (HEAT_FULL * KERNEL_TOP),
  3.6, 1 / (HEAT_FULL * KERNEL_TOP)] as unknown as ExpressionSpecification;

/** A heat's points, counted in places: `w` is a point's share of one, or as many as its cell stands for. */
export const placesInHeat = ({ features }: GeoJSON.FeatureCollection) =>
  Math.round(features.reduce((sum, { properties }) => sum + ((properties?.w as number | undefined) ?? 1), 0));

/** A layer as the theme draws it: the heat takes its steps for the ground and its strength from the places it holds, and every other layer reads on both. */
export function onGround<T extends LayerProps>(layer: T, mode: keyof typeof HEAT, places: number): T {
  return layer.type === 'heatmap'
    ? { ...layer, paint: { ...layer.paint, 'heatmap-color': HEAT[mode], 'heatmap-intensity': heatIntensity(places) } }
    : layer;
}

/**
 * Where places are dense, at overview zoom, in steps with an edge between them,
 * as an atlas prints how many people live where: Paris, Vienna and Rome are
 * seen for themselves, and so is the empty land between them. A smooth blur
 * over the same points was one stain from Spain to Poland (#3658).
 *
 * Replaces clustering rather than sitting beside it: a clustered source cannot
 * drive a heatmap, because MapLibre substitutes aggregates for the points and
 * the heat would be computed from cluster centroids.
 */
export const heatmapLayer: HeatmapLayerProps = {
  id: LAYER_HEAT,
  type: 'heatmap',
  source: SOURCE_HEAT,
  maxzoom: HEATMAP_MAX_ZOOM,
  paint: {
    // A part of a place weighs its share of it (`heatFeatures`), an overview
    // point as many places as its cell stands for (#3100), a pin one.
    'heatmap-weight': ['coalesce', ['get', 'w'], 1],
    // In screen pixels. It grows slower than the ground does, so a spot splits
    // into what it is made of on the way in.
    'heatmap-radius': ['interpolate', ['exponential', 1.35], ['zoom'], 1, 10, 3.6, 21, HEATMAP_MAX_ZOOM, 33],
    'heatmap-intensity': heatIntensity(1),
    'heatmap-color': HEAT.light,
    // Fades out across the same band the markers fade in over, so the two cross
    // rather than hand over at a line. Never quite solid: the street tiles'
    // names are under it.
    'heatmap-opacity': ['interpolate', ['linear'], ['zoom'],
      0, 0.78, MARKER_FADE_START, 0.78, HEATMAP_MAX_ZOOM, 0],
  },
};

/**
 * The pins fade in across the band the heat fades out over. The ramp is one
 * value for every pin layer, so the point and its split disc arrive together,
 * and so does whatever another map draws on a pin.
 */
export const MARKER_FADE_IN: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'],
  MARKER_FADE_START, 0, HEATMAP_MAX_ZOOM, 1];

/**
 * The scene's pin (`scene.ts`), plus what only this map has: the cross-fade
 * with the heatmap, as a `minzoom` at the start of the band and an opacity ramp
 * across it. Everything else — colour, radius, stroke — is the scene's, and
 * Discover draws the same definition.
 *
 * No `point_count` filter on the marker layers. With `cluster` off the source
 * never produces an aggregate feature, so `['!', ['has', 'point_count']]` held
 * for every feature it would ever see — a filter that selected nothing and read
 * as if clustering were still in play.
 */
export const markerLayer: CircleLayerProps = {
  ...sceneMarkerLayer,
  minzoom: MARKER_FADE_START,
  paint: {
    ...sceneMarkerLayer.paint,
    'circle-opacity': MARKER_FADE_IN,
    'circle-stroke-opacity': MARKER_FADE_IN,
  },
};

/** The split disc of a pin that shows several kinds (#1262), fading in with the pin under it. */
export const markerSplitLayer: SymbolLayerProps = {
  ...sceneSplitMarkerLayer,
  minzoom: MARKER_FADE_START,
  paint: { 'icon-opacity': MARKER_FADE_IN },
};

// The selection and the hover are the scene's as they stand: nothing about them
// changes with the heatmap, so this map adds nothing to them.
export const hoverGlowLayer: CircleLayerProps = sceneHoverGlowLayer;
export const hoverRingLayer: CircleLayerProps = sceneHoverRingLayer;
export const highlightRingLayer: LayerProps = sceneHighlightRingLayer;
export const highlightPointLayer: LayerProps = sceneHighlightPointLayer;

const LAYER_EXTENT_FILL = 'exp-extent-fill';
const LAYER_EXTENT_LINE = 'exp-extent-line';

/**
 * The wash inside the outline.
 *
 * 15%, and the number is against a specific failure: at 30% the basemap's own
 * place names stopped being readable inside Pompeii, and a traveller reading a
 * site's outline is usually reading the streets under it at the same time. The
 * fallback colour is Archaeology's amber-brown, which is the only kind with an
 * extent today; the feature's own colour is what actually paints.
 */
export const extentFillLayer: LayerProps = {
  id: LAYER_EXTENT_FILL,
  type: 'fill',
  source: SOURCE_EXTENT,
  paint: {
    'fill-color': ['coalesce', ['get', 'color'], '#B45309'],
    'fill-opacity': 0.15,
  },
};

/**
 * And the outline itself, which is what actually says where the site ends.
 *
 * Two pixels at nine tenths opacity: the fill can be faint because the line is
 * not, and the tenth that is left keeps a basemap label crossing the boundary
 * legible under it. Both layers are rendered before the marker sources, so
 * every pin and badge paints over them — MapLibre draws in the order layers are
 * added, and an outline over a pin would hide the thing the reader clicked.
 */
export const extentLineLayer: LayerProps = {
  id: LAYER_EXTENT_LINE,
  type: 'line',
  source: SOURCE_EXTENT,
  paint: {
    'line-color': ['coalesce', ['get', 'color'], '#B45309'],
    'line-width': 2,
    'line-opacity': 0.9,
  },
};
