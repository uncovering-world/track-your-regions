/**
 * What the pointer is on, among the pins and the selected object's highlight
 * dots, answered once for every gesture (#1916).
 *
 * The hover and the click both read this function, so a click opens the place
 * the hover card names: where a selected object's dot is drawn over another
 * place's pin — the Serapeum of Alexandria and Pompey's Pillar, 81 m apart, at
 * city zoom — both gestures answer the dot. A gesture that queried the layers
 * on its own could prefer them differently, which is why neither does.
 *
 * A pin answers a little beyond its dot (`sceneReachLayer`), so in a crowd several
 * may, and the nearest wins. A dot of the selected object wins over them all: it is
 * what the reader sees under the pointer. `queryRenderedFeatures` lists what it finds in rendering order, top
 * first, when asked across layers at once (`docs/tech/maplibre-patterns.md`
 * § Overlapping interactive layers has the counterpart rule for the region
 * tiles, where the order is settled by a preference instead). A layer the
 * style does not hold is left out of the query: this component unmounts its
 * sources while a region loads, and naming a missing layer makes
 * `queryRenderedFeatures` fire an error on the ordinary path of pointing at the
 * map mid-load.
 */

import type { MapGeoJSONFeature, Point } from 'maplibre-gl';
import { LAYER_CHOSEN_REACH, LAYER_HIGHLIGHT_POINT, MARKER_LAYERS } from './scene';

/** The feature under the pointer, read in the terms the gestures act on. */
export type MarkerUnderPointer =
  | {
    kind: 'pin';
    experienceId: number;
    /** The place the pin draws; null for a pin at a place's own coordinate, whose points the batch does not hold. */
    locationId: number | null;
    name: string;
    coordinates: [number, number];
  }
  | {
    kind: 'highlight';
    /** A dot of the selected object's places; null where the dot stands for the object itself. */
    locationId: number | null;
    name: string;
    coordinates: [number, number];
  };

/** The layers a pointer is answered from, in the order they are queried; only those the style holds. */
export const POINTER_LAYERS = [...MARKER_LAYERS, LAYER_HIGHLIGHT_POINT] as const;

/** What is asked of the map: whether a layer is on it, and what is drawn at a point. */
export interface QueryableMap {
  getLayer(id: string): unknown;
  queryRenderedFeatures(at: Point | [[number, number], [number, number]], options: { layers: string[] }): MapGeoJSONFeature[];
  project(place: [number, number]): { x: number; y: number };
  unproject(point: Point): { lng: number };
}

function readFeature(feature: MapGeoJSONFeature): MarkerUnderPointer | null {
  const props = feature.properties ?? {};
  const coordinates = (feature.geometry as GeoJSON.Point).coordinates as [number, number];
  const locationId = (props.locationId as number | null | undefined) ?? null;
  if (feature.layer.id === LAYER_HIGHLIGHT_POINT) {
    return { kind: 'highlight', locationId, name: String(props.name ?? ''), coordinates };
  }
  const experienceId = props.experienceId as number | undefined;
  if (experienceId == null) return null;
  return {
    kind: 'pin',
    experienceId,
    locationId,
    name: String(props.experienceName || props.name || ''),
    coordinates,
  };
}

/** What a pointer finds the towns' circles by (`TownCircles.tsx`). */
export const LAYER_TOWNS = 'exp-towns-reach';

const OVER_THE_TOWNS: readonly string[] = [LAYER_HIGHLIGHT_POINT, LAYER_CHOSEN_REACH];

export interface TownUnderPointer { name: string; at: [number, number]; places: number; been: number }

/**
 * The town whose circle is under `point`, the nearest of several. A press on it goes to the town, never to a dot beside it
 * or an outline under it. What is drawn over the circles answers before them: the open place's own dot, and the pins
 * of the person whose places the map shows together.
 */
export function townUnderPointer(map: QueryableMap, point: Point): TownUnderPointer | null {
  if (!map.getLayer(LAYER_TOWNS)) return null;
  const under = map.queryRenderedFeatures(point, { layers: [LAYER_TOWNS, ...OVER_THE_TOWNS].filter(id => map.getLayer(id)) });
  if (under.length === 0 || under.some(({ layer }) => OVER_THE_TOWNS.includes(layer.id))) return null;
  const { properties, geometry } = nearestPin(map, point, under);
  return { ...properties as Omit<TownUnderPointer, 'at'>, at: (geometry as GeoJSON.Point).coordinates as [number, number] };
}

/** Of the pins that answer at `point`, the one whose middle is nearest to it. */
export function nearestPin(map: Pick<QueryableMap, 'project' | 'unproject'>, point: Point, pins: readonly MapGeoJSONFeature[]): MapGeoJSONFeature {
  if (pins.length === 1) return pins[0];
  const { lng: pointed } = map.unproject(point);
  const away = (pin: MapGeoJSONFeature) => {
    const [lng, lat] = (pin.geometry as GeoJSON.Point).coordinates;
    // A map turned past 180° still tells a pin by the longitude its place has: Fiji's would be a world away.
    const at = map.project([lng + 360 * Math.round((pointed - lng) / 360), lat]);
    return Math.hypot(at.x - point.x, at.y - point.y);
  };
  return pins.map(pin => ({ pin, away: away(pin) })).reduce((best, next) => (next.away < best.away ? next : best)).pin;
}

/**
 * The highlight dot under `point`, else the nearest pin that answers there, or null where there is none —
 * or where none of the layers is on the map yet.
 */
export function markerUnderPointer(map: QueryableMap, point: Point): MarkerUnderPointer | null {
  const layers = POINTER_LAYERS.filter(id => map.getLayer(id));
  if (layers.length === 0) return null;
  const under = map.queryRenderedFeatures(point, { layers });
  if (under.length === 0) return null;
  if (under[0].layer.id === LAYER_HIGHLIGHT_POINT) return readFeature(under[0]);
  return townUnderPointer(map, point) ? null : readFeature(nearestPin(map, point, under));
}

/**
 * The key `useMarkerInteractions` dedupes hovers by, in one key space for both
 * layers: a pin is its object and place, a dot is `highlight:` and its place,
 * so moving between the two cannot look like staying on one thing.
 */
export function hoverKeyOf(under: MarkerUnderPointer | null): string | null {
  if (under == null) return null;
  if (under.kind === 'highlight') return `highlight:${under.locationId ?? ''}`;
  return `${under.experienceId}:${under.locationId ?? ''}`;
}
