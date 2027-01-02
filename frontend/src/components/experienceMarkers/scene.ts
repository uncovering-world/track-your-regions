/**
 * The scene of a region's places: the sources, the layers and their paint for a
 * pin, the selected object's highlight and the hover ring, and the builders of
 * the data those sources hold (#1132).
 *
 * A map with a heat under its pins, the world's and the review queue's, takes
 * the same definitions through `layers.ts`, which adds the cross-fade.
 * Declarations only, and at the bottom of the import graph: `layers.ts` imports
 * this file and never the other way.
 */

import type { CircleLayerSpecification, ExpressionSpecification } from 'maplibre-gl';
import type { HeldGround } from '../../api/experiences';
import type { MarkerData } from './buildMarkers';
import { UNTIL_ITS_GROUND } from './groundLayers';
import { HOVERED_PLACE, OPEN_PLACE, PIN, SPECK } from '../../theme/tokens';

/**
 * The GeoJSON sources the scene is drawn from, by role. The pins of places that stand on an outline or a
 * line are a source of their own (`turning`): MapLibre lays a whole source out again when a number its
 * filters read changes (`UNTIL_ITS_GROUND`), and a continent's thousands of other pins read none.
 */
export const SCENE_SOURCES = {
  markers: 'exp-markers',
  turning: 'exp-turning',
  /** One person's places while the map shows them together (#3462), taken out of the two above. */
  chosen: 'exp-chosen',
  highlight: 'exp-highlight',
  hover: 'exp-hover',
} as const;

// Layer ids
export const LAYER_MARKERS = 'exp-markers-points';
const LAYER_REACH = 'exp-markers-reach';
const LAYER_TURNING_REACH = 'exp-turning-reach';
export const LAYER_CHOSEN = 'exp-chosen-points';
export const LAYER_CHOSEN_REACH = 'exp-chosen-reach';
/** The layers a pointer over a pin is asked of. */
export const MARKER_LAYERS = [LAYER_REACH, LAYER_TURNING_REACH, LAYER_CHOSEN_REACH] as const;
export const LAYER_HOVER_GLOW = 'exp-hover-glow';
export const LAYER_HOVER_RING = 'exp-hover-ring';
export const LAYER_HIGHLIGHT_RING = 'exp-highlight-ring';
export const LAYER_HIGHLIGHT_POINT = 'exp-highlight-point';

// ── Layers ──

const ROUGH: ExpressionSpecification = ['==', ['get', 'approximate'], true];
const LEADS_FROM: ExpressionSpecification = ['coalesce', ['get', 'leads'], 0];
/** The whole zooms a pin is in its town's circle at (`townMarks`), as a tile can hold them: `|4|5|`. There it is not drawn and answers no pointer. */
const insideOf = (zooms: readonly number[]) => `|${zooms.join('|')}|`;
/** Read by a filter, whose zoom is the tile's whole one, as the circles' own is: the circle and its pins change places at once. */
const IS_INSIDE: ExpressionSpecification = ['in', ['concat', '|', ['to-string', ['zoom']], '|'], ['coalesce', ['get', 'inside'], '']];
/** Its town's circle does not stand for the pin. */
export const OUT_OF_ITS_TOWN: ExpressionSpecification = ['!', IS_INSIDE];
/** Neither its ground nor its town's circle stands for the pin: a place on an outline or a line of its own. */
export const STANDS_FOR_ITSELF: ExpressionSpecification = ['all', UNTIL_ITS_GROUND, OUT_OF_ITS_TOWN];

type Value = number | string | ExpressionSpecification;
/**
 * A value of the full dots and one of the small, at every whole zoom from the world to the streets. A dot is
 * full from its own zoom on (`leadingPins`), and grows into it on the way there.
 */
const byZoom = (full: (zoom: number) => Value, small: (zoom: number) => Value): ExpressionSpecification => [
  'interpolate', ['linear'], ['zoom'],
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
    .flatMap(zoom => [zoom, ['case', ['<=', LEADS_FROM, zoom], full(zoom), small(zoom)]]),
] as unknown as ExpressionSpecification;
/** Between two zooms a size goes evenly from one to the other. */
const from = (start: number, first: number, end: number, last: number) => (zoom: number) =>
  first + (last - first) * Math.min(1, Math.max(0, (zoom - start) / (end - start)));

const FULL = from(2, 3, 5, 4);
/** Over a country a crowd's full dots stand beside the towns' circles, and stay smaller than most of them. */
const FULL_BESIDE_TOWNS = from(7, 3, 10, 4);
const CLOSE_BY = from(14, 0, 17, 1);
const SMALL = from(5, 1.75, 17, 2.75);
/**
 * From afar the heat stands for a crowd's small dots: with no size they neither show nor answer the pointer. A whole
 * zoom, since MapLibre draws between two whole zooms and answers a pointer at the very zoom: the two would come apart.
 */
const HEAT_STANDS_TO = 4;
/** Where towns carry the places the heat has gone by then (`heatBeforeTowns`), so a dot far from every town shows. */
const small = (size: (zoom: number) => Value) => (zoom: number): Value =>
  (zoom <= HEAT_STANDS_TO ? ['case', ['==', ['get', zoom === HEAT_STANDS_TO ? 'heated' : 'crowded'], true], 0, size(zoom)] as unknown as ExpressionSpecification : size(zoom));

/** One pin per place that has no ground to turn into (`sceneTurningLayers`). */
export const sceneMarkerLayer: CircleLayerSpecification = {
  id: LAYER_MARKERS,
  type: 'circle',
  source: SCENE_SOURCES.markers,
  filter: OUT_OF_ITS_TOWN,
  // The places the traveller has been to lie on top, and the best known over the rest.
  layout: { 'circle-sort-key': ['case', ['==', ['get', 'color'], PIN.been], 1, ['-', 0, LEADS_FROM]] },
  paint: {
    // Ink, or green once the traveller has been (ADR-0314): the kind is the list's and the hover card's to say.
    // Over a country a small dot is grey, so that hundreds of them stay behind the best known.
    //
    // A pin the source placed only roughly (#1853) is a ring in its colour
    // rather than a disc (#1912): "about here", so a traveller does not
    // navigate to it as if it were exact. The point's card says why.
    'circle-color': byZoom(() => ['case', ROUGH, '#ffffff', ['get', 'color']], zoom => ['case', ROUGH, '#ffffff', zoom < 10 ? SPECK : ['get', 'color']]),
    'circle-radius': byZoom(zoom => ['case', ['==', ['get', 'crowded'], true], FULL_BESIDE_TOWNS(zoom) + CLOSE_BY(zoom), FULL(zoom) + CLOSE_BY(zoom)], small(SMALL)),
    'circle-stroke-width': byZoom(() => ['case', ROUGH, 2, 1.5], small(zoom => ['case', ROUGH, 1, from(8, 0, 11, 0.8)(zoom)])),
    'circle-stroke-color': byZoom(() => ['case', ROUGH, ['get', 'color'], '#ffffff'], zoom => ['case', ROUGH, zoom < 10 ? SPECK : ['get', 'color'], '#ffffff']),
  },
};

/**
 * How far from its middle a pin answers the pointer, whatever its size: a target of 24 pixels across, which
 * WCAG 2.2 asks for. Nothing is drawn of it. A small dot the heat stands for does not answer.
 */
export const sceneReachLayer: CircleLayerSpecification = {
  id: LAYER_REACH,
  type: 'circle',
  source: SCENE_SOURCES.markers,
  filter: OUT_OF_ITS_TOWN,
  layout: sceneMarkerLayer.layout,
  paint: { 'circle-opacity': 0, 'circle-radius': byZoom(() => 12, small(() => 12)) },
};

const IS_FULL: ExpressionSpecification = ['<=', LEADS_FROM, ['zoom']];
const turning = { source: SCENE_SOURCES.turning };
/**
 * The pins of places standing on an outline or a line, each until the place is drawn as that
 * (`UNTIL_ITS_GROUND`, `groundLayers.ts`): the scene's pin in all else. The small ones lie under every
 * other pin and the full ones over, so a small dot never covers a full one.
 */
export const sceneTurningLayers: { small: CircleLayerSpecification; full: CircleLayerSpecification; reach: CircleLayerSpecification } = {
  small: { ...sceneMarkerLayer, ...turning, id: 'exp-turning-small', filter: ['all', STANDS_FOR_ITSELF, ['!', IS_FULL]] },
  full: { ...sceneMarkerLayer, ...turning, id: 'exp-turning-full', filter: ['all', STANDS_FOR_ITSELF, IS_FULL] },
  reach: { ...sceneReachLayer, ...turning, id: LAYER_TURNING_REACH, filter: STANDS_FOR_ITSELF },
};

/** How much larger than another full dot one of the person's is. */
const CHOSEN_LARGER = 1.7;
const chosenRadius = (zoom: number) => CHOSEN_LARGER * (FULL(zoom) + CLOSE_BY(zoom));
/**
 * The pins of one person's places while the map shows them together (#3462): each larger than any other and
 * at every zoom, over the heat and the towns' circles, in the colour it always has.
 */
export const sceneChosenLayers: { pins: CircleLayerSpecification; reach: CircleLayerSpecification } = {
  pins: {
    ...sceneMarkerLayer,
    id: LAYER_CHOSEN,
    source: SCENE_SOURCES.chosen,
    filter: UNTIL_ITS_GROUND,
    paint: {
      ...sceneMarkerLayer.paint,
      // As much a value of each pin's own as the scene's, so the two share a drawing program.
      'circle-radius': byZoom(chosenRadius, chosenRadius),
      'circle-stroke-width': byZoom(() => ['case', ROUGH, 3, 2], () => 2),
    },
  },
  reach: { ...sceneReachLayer, id: LAYER_CHOSEN_REACH, source: SCENE_SOURCES.chosen, filter: UNTIL_ITS_GROUND },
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
 * The hover: a soft blue glow and a ring over it. A ring at the pin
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
    'circle-radius': 24,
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
    'circle-radius': 18,
    'circle-stroke-width': 3,
    'circle-stroke-color': HOVERED_PLACE,
    'circle-stroke-opacity': 1,
  },
};

// ── Data ──

/**
 * What every hover source starts from, and what it goes back to when the
 * pointer leaves. One collection, shared: every file that writes a hover source
 * clears it, and identical literals are things to keep in step for no gain.
 */
export const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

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
 * gives way at, since the hover layers paint a plain point by geometry alone.
 * Every writer goes through here, so a property the layers start reading is
 * added once rather than at literals the compiler cannot connect.
 */
export function buildPointsHoverData(
  points: ReadonlyArray<[number, number] | RingPoint>,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: points.map(point => {
      const { coordinates, untilZoom } = Array.isArray(point) ? { coordinates: point, untilZoom: undefined } : point;
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates },
        properties: untilZoom != null ? { untilZoom } : {},
      };
    }),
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
interface HighlightPlace {
  coordinates: [number, number];
  locationId: number | null;
  name: string | null;
  untilZoom?: number;
}

/**
 * The dot of a selected place standing on its outline or line: at its pin, the
 * point the database put on its ground, and only while the pin is drawn, so
 * the ground marks the selection from its zoom on. It stands for no one place
 * and is called nothing of its own.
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
 * The payload of the two sources of pins: one feature per pin the builder made
 * (`buildExperienceMarkers`).
 */
export function buildMarkerFeatures(
  markers: ReadonlyArray<MarkerData>,
  /** Whether the traveller has been to the place a pin stands for. */
  isBeen: (placeId: number) => boolean = () => false,
  /** The zoom each pin is a full dot from (`leadingPins`); left out where every one always is. */
  leading?: ReadonlyMap<string, number>,
  /** Whether the pins are a crowd, whose small dots the heat stands for from afar. */
  crowded = false,
  /** The whole zooms each pin is in its town's circle at (`townMarks`). */
  inside?: ReadonlyMap<string, readonly number[]>,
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
        locationId: m.locationId,
        name: m.locationName || m.experience.name,
        experienceName: m.experience.name,
        color: isBeen(m.locationId ?? m.experienceId) ? PIN.been : PIN.place,
        // A place the traveller has been to is always a full dot: it is what the map is read for.
        ...(leading && !isBeen(m.locationId ?? m.experienceId) ? { leads: leading.get(m.id) ?? 0, crowded, heated: crowded && !inside?.size } : {}),
        ...(inside?.has(m.id) ? { inside: insideOf(inside.get(m.id)!) } : {}),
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
