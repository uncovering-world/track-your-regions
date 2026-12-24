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

import type { CircleLayerSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import type { HeldGround } from '../../api/experiences';
import type { MarkerData } from './buildMarkers';
import { UNTIL_ITS_GROUND } from './groundLayers';
import { HOVERED_PLACE, OPEN_PLACE } from '../../theme/tokens';
import { experienceColor } from '../../utils/kindColors';

/** The three GeoJSON sources the scene is drawn from, by role. */
export const SCENE_SOURCES = {
  markers: 'exp-markers',
  highlight: 'exp-highlight',
  hover: 'exp-hover',
} as const;

// Layer ids
export const LAYER_MARKERS = 'exp-markers-points';
/** The split disc drawn over a pin that shows several kinds (#1262). */
export const LAYER_MARKERS_SPLIT = 'exp-markers-split';
/**
 * The layers one pin is drawn with: its point and the split disc over a pin
 * that shows several kinds. Queried together, because a pointer over either is
 * a pointer over the same pin.
 */
export const MARKER_LAYERS = [LAYER_MARKERS, LAYER_MARKERS_SPLIT] as const;
export const LAYER_HOVER_GLOW = 'exp-hover-glow';
export const LAYER_HOVER_RING = 'exp-hover-ring';
export const LAYER_HIGHLIGHT_RING = 'exp-highlight-ring';
export const LAYER_HIGHLIGHT_POINT = 'exp-highlight-point';

// ── Layers ──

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
  paint: {
    // Decided once, in `experienceColor` (the kind's colour, refined by the type
    // where the types are told apart), and carried on the feature: a `match` on
    // the type value here has no literal to key a museum's blue on and drops a
    // monument into the fallback (#814).
    //
    // A pin the source placed only roughly (#1853) is a ring in that colour
    // rather than a disc (#1912): "about here", so a traveller does not
    // navigate to it as if it were exact. The point's card says why.
    'circle-color': ['case', ['==', ['get', 'approximate'], true], '#ffffff', ['get', 'color']],
    'circle-radius': 6,
    'circle-stroke-width': ['case', ['==', ['get', 'approximate'], true], 3, 2],
    'circle-stroke-color': ['case', ['==', ['get', 'approximate'], true], ['get', 'color'], '#ffffff'],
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

/**
 * A pin that shows several kinds of a place, drawn over its plain disc as a disc
 * split into one slice per kind (#1262): the Capitoline Museums half blue for
 * Art Museums and half brown for Archaeology. The image is drawn on first use
 * from the colours its name carries (`addSplitPinImages`). The split disc is one
 * of the pin's interactive layers (`MARKER_LAYERS`); the plain disc under it is
 * what shows if the image cannot be drawn.
 */
export const sceneSplitMarkerLayer: SymbolLayerSpecification = {
  id: LAYER_MARKERS_SPLIT,
  type: 'symbol',
  source: SCENE_SOURCES.markers,
  filter: ['all', ['has', 'icon'], UNTIL_ITS_GROUND],
  layout: {
    'icon-image': ['get', 'icon'],
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  },
};

/** A pin's layers, bottom to top: the point, then its split disc over it. */
export const SCENE_MARKER_ORDER = [sceneMarkerLayer, sceneSplitMarkerLayer] as const;

/** The image name of a split pin: its colours, in the kinds' display order. */
const SPLIT_PIN_PREFIX = 'pin-split:';
export function splitPinIcon(colors: readonly string[]): string {
  return `${SPLIT_PIN_PREFIX}${colors.join(',')}`;
}

/**
 * The split disc of a pin whose kinds have these colours, one slice per kind,
 * on both maps; undefined where every slice would be one colour, so the plain
 * disc is drawn.
 */
export function splitPinIconFor(colors: readonly string[]): string | undefined {
  return new Set(colors).size > 1 ? splitPinIcon(colors) : undefined;
}

/** The disc's radius and stroke, the plain pin's (`sceneMarkerLayer`). */
const PIN_RADIUS = 6;
const PIN_STROKE = 2;
const PIXEL_RATIO = 2;

/**
 * A split disc as MapLibre takes an image, or null where no canvas can be had
 * (a test's DOM, a browser that refuses one): the plain disc under it stays.
 */
export function drawSplitPin(colors: readonly string[]): { width: number; height: number; data: Uint8ClampedArray } | null {
  const size = (PIN_RADIUS + PIN_STROKE) * 2 * PIXEL_RATIO;
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return null;
  canvas.width = size;
  canvas.height = size;
  const centre = size / 2;
  const radius = PIN_RADIUS * PIXEL_RATIO;
  colors.forEach((color, i) => {
    const from = -Math.PI / 2 + (2 * Math.PI * i) / colors.length;
    const to = -Math.PI / 2 + (2 * Math.PI * (i + 1)) / colors.length;
    ctx.beginPath();
    ctx.moveTo(centre, centre);
    ctx.arc(centre, centre, radius, from, to);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  });
  // MapLibre draws a circle's stroke outside its radius, so the ring is centred
  // half a stroke out: a split pin is the plain pin's size, not a smaller disc.
  ctx.beginPath();
  ctx.arc(centre, centre, (PIN_RADIUS + PIN_STROKE / 2) * PIXEL_RATIO, 0, 2 * Math.PI);
  ctx.lineWidth = PIN_STROKE * PIXEL_RATIO;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  return { width: size, height: size, data: ctx.getImageData(0, 0, size, size).data };
}

/** The part of a map this needs, so a test can hand in a stand-in. */
interface ImageHost {
  on(type: 'styleimagemissing', listener: (e: { id: string }) => void): unknown;
  off(type: 'styleimagemissing', listener: (e: { id: string }) => void): unknown;
  hasImage(id: string): boolean;
  addImage(id: string, image: { width: number; height: number; data: Uint8ClampedArray }, options: { pixelRatio: number }): unknown;
}

/**
 * Draw a split pin's image the first time the map asks for it, on either map
 * (#1262). Returns the way to stop.
 */
export function addSplitPinImages(map: ImageHost): () => void {
  const onMissing = (e: { id: string }) => {
    if (!e.id.startsWith(SPLIT_PIN_PREFIX) || map.hasImage(e.id)) return;
    const image = drawSplitPin(e.id.slice(SPLIT_PIN_PREFIX.length).split(','));
    if (image) map.addImage(e.id, image, { pixelRatio: PIXEL_RATIO });
  };
  map.on('styleimagemissing', onMissing);
  return () => { map.off('styleimagemissing', onMissing); };
}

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

/** A marker's `icon` property, present only where its kinds split the disc. */
function splitIconProperty(colors: readonly string[] | undefined): { icon?: string } {
  const icon = colors ? splitPinIconFor(colors) : undefined;
  return icon ? { icon } : {};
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
        // for `experienceId`/`locationId`, the popup for the names.
        experienceId: m.experienceId,
        // The other objects that list the point, comma-joined, since a feature's
        // property comes back from `queryRenderedFeatures` as a scalar
        // (`featureShowsExperience`). Absent on the pin of one object.
        ...(m.experienceIds.length > 1 ? { alsoOf: m.experienceIds.slice(1).join(',') } : {}),
        locationId: m.locationId,
        name: m.locationName || m.experience.name,
        experienceName: m.experience.name,
        // The pin's colour, decided once for every surface (`experienceColor`):
        // the kind's, refined by the type where the types are told apart.
        color: m.kindColors?.[0] ?? experienceColor(m.experience.kind_id, m.experience.type),
        // A pin that shows several kinds of the place draws them as a split disc
        // (#1262), except a point placed only roughly, whose ring the disc would
        // cover: its card says so either way, and the ring is what a traveller
        // navigating by the map needs (#1912).
        ...(m.location?.approximate != null ? {} : splitIconProperty(m.kindColors)),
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
