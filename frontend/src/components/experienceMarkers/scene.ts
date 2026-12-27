/**
 * The one scene both experience maps draw: the sources, the layers and their
 * paint for a pin, the selected object's highlight and the hover ring, and the
 * builders of the data those sources hold (#1132).
 *
 * Map mode declares its layers in react-map-gl JSX and Discover calls MapLibre
 * directly, so the two had each their own copy of every value here — the ring's
 * colour and radii, the highlight's red — and a change made
 * in one file and missed in the other failed nothing. Each map now takes these
 * definitions and adds only what is genuinely its own: Map mode the minzoom and
 * the opacity ramps of its cross-fade with the heatmap (`layers.ts`), Discover
 * its clustering (`discover/discoverMapLayers.ts`). The ids are shared as well:
 * the two are separate map instances, so the same id on both is no collision.
 *
 * Declarations only, and at the bottom of the import graph: `layers.ts` imports
 * this file and never the other way, so neither map's own additions can leak
 * into the other's.
 */

import type { CircleLayerSpecification, ExpressionSpecification } from 'maplibre-gl';
import type { HeldGround } from '../../api/experiences';
import type { MarkerData } from './buildMarkers';
import { UNTIL_ITS_GROUND } from './groundLayers';
import { HOVERED_PLACE, OPEN_PLACE, PIN, SPECK } from '../../theme/tokens';

/** The three GeoJSON sources the scene is drawn from, by role. */
export const SCENE_SOURCES = {
  markers: 'exp-markers',
  highlight: 'exp-highlight',
  hover: 'exp-hover',
} as const;

// Layer ids
export const LAYER_MARKERS = 'exp-markers-points';
/** The layers a pin is drawn with, which a pointer over it is asked of. */
export const MARKER_LAYERS = [LAYER_MARKERS] as const;
export const LAYER_HOVER_GLOW = 'exp-hover-glow';
export const LAYER_HOVER_RING = 'exp-hover-ring';
export const LAYER_HIGHLIGHT_RING = 'exp-highlight-ring';
export const LAYER_HIGHLIGHT_POINT = 'exp-highlight-point';

// ── Layers ──

/** The pin of one of a long list's lesser-known places (`buildMarkerFeatures`). */
const MINOR: ExpressionSpecification = ['==', ['get', 'minor'], true];

/**
 * One pin per place, until the place is drawn as its outline or line
 * (`UNTIL_ITS_GROUND`, `groundLayers.ts`). The source as Map mode holds it never
 * produces an aggregate feature, and Discover, whose source clusters, adds the
 * not-a-cluster test itself as its declared difference.
 */
export const sceneMarkerLayer: CircleLayerSpecification = {
  id: LAYER_MARKERS,
  type: 'circle',
  source: SCENE_SOURCES.markers,
  filter: UNTIL_ITS_GROUND,
  // Where pins crowd, the places the traveller has been to lie on top, and the lesser-known under the rest.
  layout: { 'circle-sort-key': ['case', ['==', ['get', 'color'], PIN.been], 1, MINOR, -1, 0] },
  paint: {
    // Ink, or green once the traveller has been (ADR-0314): the kind is the list's and the hover card's to say.
    //
    // A pin the source placed only roughly (#1853) is a ring in its colour
    // rather than a disc (#1912): "about here", so a traveller does not
    // navigate to it as if it were exact. The point's card says why.
    'circle-color': ['interpolate', ['linear'], ['zoom'],
      8, ['case', ['==', ['get', 'approximate'], true], '#ffffff', MINOR, SPECK, ['get', 'color']],
      10, ['case', ['==', ['get', 'approximate'], true], '#ffffff', ['get', 'color']]],
    // Small over a country, where hundreds stand side by side, and full size over a city. The
    // lesser-known are specks over a country and catch up on the way in, so a country opens on
    // the places it is known for with the rest still there. From afar, where the heat stands for
    // them (`MARKER_FADE_START`), a speck has no size, so it neither shows nor answers the pointer.
    'circle-radius': ['interpolate', ['linear'], ['zoom'],
      2, ['case', MINOR, 0, 3], 4.5, ['case', MINOR, 0, 4.25], 5, ['case', MINOR, 2, 4.5], 8, ['case', MINOR, 3, 5], 11, 6],
    'circle-stroke-width': ['interpolate', ['linear'], ['zoom'],
      4.5, ['case', MINOR, 0, ['==', ['get', 'approximate'], true], 2, 1.5],
      5, ['case', ['==', ['get', 'approximate'], true], ['case', MINOR, 1, 2], MINOR, 0, 1.5], 11, ['case', ['==', ['get', 'approximate'], true], 3, 2]],
    // A speck has no white edge: on the dark ground hundreds of them would be all edge. One placed only
    // roughly is a small ring, as its pin is a ring, from the zoom a speck shows at.
    'circle-stroke-color': ['interpolate', ['linear'], ['zoom'],
      8, ['case', MINOR, SPECK, ['==', ['get', 'approximate'], true], ['get', 'color'], '#ffffff'],
      10, ['case', ['==', ['get', 'approximate'], true], ['get', 'color'], '#ffffff']],
  },
};

/**
 * The selected object's places: a dark red ring around a dot of the same red. A dot at the pin
 * of a place standing on its outline or line goes where its pin goes, at its
 * ground's zoom (`UNTIL_ITS_GROUND`): from there the place is its ground, and
 * the ground marks the selection itself (`groundLayers.ts`, #2763). Meidan Emam
 * at zoom 16 is its square drawn stronger, with no ring over its name.
 */
export const sceneHighlightRingLayer: CircleLayerSpecification = {
  id: LAYER_HIGHLIGHT_RING,
  type: 'circle',
  source: SCENE_SOURCES.highlight,
  filter: UNTIL_ITS_GROUND,
  paint: {
    'circle-color': 'transparent',
    'circle-radius': 14,
    'circle-stroke-width': 3,
    'circle-stroke-color': OPEN_PLACE,
    'circle-stroke-opacity': 0.8,
  },
};

export const sceneHighlightPointLayer: CircleLayerSpecification = {
  id: LAYER_HIGHLIGHT_POINT,
  type: 'circle',
  source: SCENE_SOURCES.highlight,
  filter: UNTIL_ITS_GROUND,
  paint: {
    'circle-color': OPEN_PLACE,
    'circle-radius': 6,
    'circle-stroke-width': 2,
    'circle-stroke-color': '#ffffff',
  },
};

/**
 * The hover: a soft blue glow and a ring over it. Both radii are read off the
 * feature first, so a ring can be sized to sit outside a bubble it surrounds
 * (`buildSizedRing`); a plain point is ringed at the defaults. A ring at the pin
 * of a place standing on its outline or line goes where its pin goes, as the
 * selection's does (#2772): from there the hovered ground is drawn stronger
 * instead (`groundLayers.ts`).
 */
export const sceneHoverGlowLayer: CircleLayerSpecification = {
  id: LAYER_HOVER_GLOW,
  type: 'circle',
  source: SCENE_SOURCES.hover,
  filter: UNTIL_ITS_GROUND,
  paint: {
    'circle-color': HOVERED_PLACE,
    'circle-radius': ['coalesce', ['get', 'hoverRadius'], 24],
    'circle-opacity': 0.18,
    'circle-blur': 0.6,
  },
};

export const sceneHoverRingLayer: CircleLayerSpecification = {
  id: LAYER_HOVER_RING,
  type: 'circle',
  source: SCENE_SOURCES.hover,
  filter: UNTIL_ITS_GROUND,
  paint: {
    'circle-color': 'transparent',
    'circle-radius': ['coalesce', ['get', 'ringRadius'], 18],
    'circle-stroke-width': 3,
    'circle-stroke-color': HOVERED_PLACE,
    'circle-stroke-opacity': 1,
  },
};

/** A pin's layers, bottom to top. */
export const SCENE_MARKER_ORDER = [sceneMarkerLayer] as const;

/**
 * What is painted over the pins, bottom to top: the selection, then the hover.
 * The hover is on top because it answers the pointer, which can be over a
 * selected place as well as over a pin. Both maps add these in this order.
 */
export const SCENE_OVERLAY_ORDER = [
  sceneHighlightRingLayer, sceneHighlightPointLayer, sceneHoverGlowLayer, sceneHoverRingLayer,
] as const;

// ── Data ──

/**
 * What every hover source starts from, and what it goes back to when the
 * pointer leaves. One collection, shared: every file that writes a hover source
 * clears it, and identical literals are things to keep in step for no gain.
 */
export const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * A ring sized to sit just outside a drawn circle of `radius` pixels — a
 * cluster bubble, which is bigger than the default ring and would swallow it.
 */
export function buildSizedRing(
  coordinates: [number, number],
  radius: number,
): GeoJSON.Feature<GeoJSON.Point> {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates },
    properties: { hoverRadius: radius + 10, ringRadius: radius + 4 },
  };
}

/**
 * A point a ring is drawn at, and for the pin of a place standing on its
 * outline or line the zoom from which the ground is the place and the ring goes.
 */
export interface RingPoint {
  coordinates: [number, number];
  untilZoom?: number;
}

/**
 * The ring's payload: points that carry nothing but the zoom a grounded pin
 * gives way at — the hover layers paint a plain point by geometry alone — then
 * any rings sized to a bubble. Every writer on both maps goes through here, so
 * a property the layers start reading is added once rather than at literals the
 * compiler cannot connect.
 */
export function buildPointsHoverData(
  points: ReadonlyArray<[number, number] | RingPoint>,
  sizedRings: ReadonlyArray<GeoJSON.Feature<GeoJSON.Point>> = [],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      ...points.map(point => {
        const { coordinates, untilZoom } = Array.isArray(point) ? { coordinates: point, untilZoom: undefined } : point;
        return {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates },
          properties: untilZoom != null ? { untilZoom } : {},
        };
      }),
      ...sizedRings,
    ],
  };
}

/** The single-point case, which is most of the writers. */
export function buildPointHoverData(coords: [number, number]): GeoJSON.FeatureCollection {
  return buildPointsHoverData([coords]);
}

/**
 * A place the highlight draws: where, which place (null for the object's own
 * point), what it is called — null for the one point of an object with no
 * other, which is the object and is called nothing of its own (#1917) — and,
 * for the pin of a place standing on its outline or line, the zoom from which
 * the place is drawn as that ground and the dot goes (#2763).
 */
export interface HighlightPlace {
  coordinates: [number, number];
  locationId: number | null;
  name: string | null;
  untilZoom?: number;
}

/**
 * The dot of a selected place standing on its outline or line: at its pin, the
 * point the database put on its ground, and only while the pin is drawn, so
 * the ground marks the selection from its zoom on. It stands for no one place
 * and is called nothing of its own. Both maps mark such a place through here.
 */
export function groundPinPlace(ground: Pick<HeldGround, 'pin' | 'shape_min_zoom' | 'geometry'>): HighlightPlace {
  // Until its outline or line is read the place is its pin at every zoom
  // (ADR-0241), and so is its dot.
  const place: HighlightPlace = { coordinates: ground.pin, locationId: null, name: null };
  return ground.geometry ? { ...place, untilZoom: ground.shape_min_zoom } : place;
}

/**
 * The highlight's payload. `locationId` is what a dot's hover names to the
 * panel, so a dot that stands for no one place — a place's own coordinate when
 * none of its points is at hand — carries null, and the listeners that hand the
 * hover over read null as "no place to name".
 */
export function buildHighlightData(places: ReadonlyArray<HighlightPlace>): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: places.map(p => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: p.coordinates },
      properties: {
        locationId: p.locationId,
        name: p.name,
        ...(p.untilZoom != null ? { untilZoom: p.untilZoom } : {}),
      },
    })),
  };
}

/**
 * Whether a feature of the markers source is a pin of this object: the place it
 * opens, or another object that lists the same point (`MarkerData.experienceIds`),
 * as Seville's World Heritage site lists Seville Cathedral's.
 */
export function featureShowsExperience(
  properties: GeoJSON.GeoJsonProperties | undefined, experienceId: number,
): boolean {
  if (properties?.experienceId === experienceId) return true;
  const also = properties?.alsoOf;
  return typeof also === 'string' && also.split(',').includes(String(experienceId));
}

/**
 * The markers source's payload: one feature per pin the builder made
 * (`buildExperienceMarkers`).
 */
export function buildMarkerFeatures(
  markers: ReadonlyArray<MarkerData>,
  /** Whether the traveller has been to the place a pin stands for. */
  isBeen: (placeId: number) => boolean = () => false,
  /** The pins drawn at full size over a country (`leadingPins`); left out where every one is. */
  leading?: ReadonlySet<string>,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: markers.map((m) => ({
      type: 'Feature' as const,
      // The place's key, `${experienceId}-${locationId}` (`MarkerData.id`).
      // Nothing reads it back — the handlers ask for `experienceId` and
      // `locationId` — and MapLibre does not key feature-state by it: a string
      // id is parsed to its leading integer, which is the object's, so every
      // place of an object shares one. A layer that starts reading
      // feature-state here needs a numeric id of the place's own first.
      id: m.id,
      geometry: { type: 'Point' as const, coordinates: [m.longitude, m.latitude] },
      properties: {
        // No `id` here: the feature-level one above is what identifies a
        // marker, and nothing reads a property by that name — the handlers ask
        // for `experienceId`/`locationId`, the hover card for the names.
        experienceId: m.experienceId,
        // The other objects that list the point, comma-joined, since a feature's
        // property comes back from `queryRenderedFeatures` as a scalar
        // (`featureShowsExperience`). Absent on the pin of one object.
        ...(m.experienceIds.length > 1 ? { alsoOf: m.experienceIds.slice(1).join(',') } : {}),
        locationId: m.locationId,
        name: m.locationName || m.experience.name,
        experienceName: m.experience.name,
        color: isBeen(m.locationId ?? m.experienceId) ? PIN.been : PIN.place,
        // A place the traveller has been to is never one of the specks: it is what the map is read for.
        ...(leading && !leading.has(m.id) && !isBeen(m.locationId ?? m.experienceId) ? { minor: true } : {}),
        // Whether the source placed the point only roughly (#1853), which the
        // pin shows as a ring rather than a disc (#1912).
        approximate: m.location?.approximate != null,
        // The zoom from which the place is drawn as its outline or line and
        // its pin goes (#2652); absent on a pin drawn at every zoom, which a
        // place whose outline or line the view has not read yet is (ADR-0241).
        ...(m.ground?.geometry ? { untilZoom: m.ground.shape_min_zoom } : {}),
      },
    })),
  };
}
