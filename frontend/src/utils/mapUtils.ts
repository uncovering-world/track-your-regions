/**
 * Shared map utilities
 */

import { coordEach } from '@turf/turf';
import type { MapRef } from 'react-map-gl/maplibre';
import { NEAR_GLOBAL_DEG } from '@tyr/shared/geometry';

/** What a map needs to frame a shape: the box, and where to point the camera. */
export interface GeoFocus {
  /** [west, south, east, north]; west > east means the box crosses the antimeridian. */
  bbox: [number, number, number, number];
  /** [lng, lat] — the centre of the box measured in the frame the box was chosen in. */
  anchorPoint: [number, number];
}

/**
 * Measure a shape the way the database measures a region (#666).
 *
 * `turf.bbox` has no notion of the antimeridian: it returns the extremes of the
 * raw longitudes, so a shape reaching over the dateline comes back as
 * `[-180, …, 180]` — a claim that it spans the world. Selecting the Far Eastern
 * Federal District or Fiji in the GADM world view framed the whole globe at
 * zoom 1 for exactly that reason, the region cut in two against the edges,
 * while the same places in a custom world view were framed from `focus_bbox`
 * and came out right.
 *
 * The rule here is the one the trigger applies to `focus_bbox`: measure the
 * shape twice, once in [-180, 180] and once with negative longitudes carried up
 * by 360, and keep the tighter of the two. A shape that is tighter shifted
 * crosses the antimeridian and is returned in this repository's `west > east`
 * convention; one that is wide either way really does wrap the world and is
 * returned as it stands, so Antarctica keeps its full-width box.
 *
 * Unlike PostGIS, the shift here is one-way, so it needs no counterpart to the
 * trigger's snap: `ST_ShiftLongitude` also carries anything past +180 back down
 * to negative, which is what made the overshoot in GADM's geometry read as a
 * 370-degree span. Adding 360 only to negative longitudes leaves a vertex at
 * 180.0000000000001 where it is.
 *
 * Returns null for a shape with no coordinates — an empty collection has no
 * frame, and there is nothing useful to fly to.
 */
export function focusFromGeoJson(geojson: GeoJSON.GeoJSON): GeoFocus | null {
  let south = Infinity;
  let north = -Infinity;
  let normWest = Infinity;
  let normEast = -Infinity;
  let shiftWest = Infinity;
  let shiftEast = -Infinity;

  coordEach(geojson, ([lng, lat]) => {
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lng < normWest) normWest = lng;
    if (lng > normEast) normEast = lng;
    const shifted = lng < 0 ? lng + 360 : lng;
    if (shifted < shiftWest) shiftWest = shifted;
    if (shifted > shiftEast) shiftEast = shifted;
  });

  if (!Number.isFinite(normWest) || !Number.isFinite(south)) return null;

  const normSpan = normEast - normWest;
  const shiftSpan = shiftEast - shiftWest;
  const centerLat = (south + north) / 2;

  if (shiftSpan < normSpan && shiftSpan <= NEAR_GLOBAL_DEG) {
    const toNormal = (lng: number) => (lng > 180 ? lng - 360 : lng);
    let centerLng = (shiftWest + shiftEast) / 2;
    if (centerLng > 180) centerLng -= 360;
    return {
      bbox: [toNormal(shiftWest), south, toNormal(shiftEast), north],
      anchorPoint: [centerLng, centerLat],
    };
  }

  return {
    bbox: [normWest, south, normEast, north],
    anchorPoint: [(normWest + normEast) / 2, centerLat],
  };
}

/** A react-map-gl ref or the MapLibre map behind it — whichever a surface holds. */
export type MapLike = MapRef | ReturnType<MapRef['getMap']>;

export interface FrameOptions {
  /** How much of each edge the frame keeps clear; one number for all four, or each side's own. */
  padding?: number | { top: number; bottom: number; left: number; right: number };
  duration?: number;
  /**
   * The ceiling on the zoom. Without it the ceiling is the size-derived one
   * (12, or 6 and 4 past continent spans), which is a region's: a region is
   * never framed closer than its streets. A frame of pins metres apart — the
   * review card's two points of one place — names a higher one, since at 12
   * two pins 450 m apart are twelve pixels and read as one.
   */
  maxZoom?: number;
  /**
   * The floor under the zoom the box asks for. `smartFitBounds` defaults it to 1:
   * a stored region on the main map is one region, and framing it at zoom 0
   * shows the globe instead. `frameGeoJson` defaults it to 0: a shape a surface
   * holds may be world-scale on purpose -- every region plus every gap of an
   * import, in a half-width pane -- and a floor would crop what it was asked to
   * show.
   */
  minZoom?: number;
  /**
   * Frames a wide box as a globe shows it (`onAGlobe`): on the traveller's map, where the
   * question is what there is to visit. An editor frames all the land it edits, on a flat map.
   */
  onAGlobe?: boolean;
}

/** The latitude halfway between two on the map, which stretches the north: 42 for Asia, not 30. */
function middleOnTheMap(south: number, north: number): number {
  const heightOf = (latitude: number) => Math.asinh(Math.tan((latitude * Math.PI) / 180));
  return (Math.atan(Math.sinh((heightOf(south) + heightOf(north)) / 2)) * 180) / Math.PI;
}

/** Next to no place of the catalogue stands north of this: a church on Svalbard, a camp on Beechey Island. */
const ARCTIC = 72;

type Box = [west: number, south: number, east: number, north: number];

/**
 * A continent's box without the islands north of the 72nd parallel. The projection stretches them
 * past the size of the rest: Franz Josef Land takes as much of a frame of Europe as the land from
 * Denmark to Crete. A land of the north alone, Svalbard or Greenland, keeps its box.
 */
function belowTheArctic([west, south, east, north]: Box): Box {
  return north > ARCTIC && north - south > 40 ? [west, south, east, ARCTIC] : [west, south, east, north];
}

/** A box narrower than this is all but flat on a globe. */
const WIDE = 30;
/** How far from its middle towards a corner a continent's land is taken to reach: its box's corners are mostly sea. */
const TO_THE_CORNER = 0.8;

/** The box a traveller's map opens a region on: its main land, where far islands would push the map away, else the whole. */
export const openingBox = (region: { landBbox?: Box; focusBbox?: Box | null } | null | undefined): Box | null | undefined =>
  region?.landBbox ?? region?.focusBbox;

/**
 * A box to frame on a globe, without a continent's Arctic islands and without its empty corners.
 *
 * MapLibre fits a box by its corners. On a globe the corner nearest the equator stands furthest out:
 * Europe's lies in the ocean off Morocco, and fitting it left Europe half the map. So a wide box is
 * narrowed until its corner stands where the land may still reach, which is the further of the middle
 * of its side and a point most of the way to the corner. Africa, widest at the equator, keeps its box.
 */
export function onAGlobe(box: Box): Box {
  const [west, south, east, north] = belowTheArctic(box);
  const width = (west > east ? east + 360 : east) - west;
  if (width <= WIDE || width >= 180) return [west, south, east, north];
  const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
  const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
  const middle = (south + north) / 2;
  const lowest = Math.max(south, Math.min(north, 0));
  const reach = Math.max(
    cos(middle) * sin(width / 2),
    cos(middle + TO_THE_CORNER * (lowest - middle)) * sin((TO_THE_CORNER * width) / 2),
  );
  const half = (Math.asin(Math.min(1, reach / cos(lowest))) * 180) / Math.PI;
  if (half > 0.98 * (width / 2)) return [west, south, east, north];
  const wrapped = (longitude: number) => (longitude > 180 ? longitude - 360 : longitude);
  return [wrapped(west + width / 2 - half), south, wrapped(west + width / 2 + half), north];
}

/** The flat map under the globe ends at 85.05°, and a box that goes on to the pole has no place on it. */
const LAST_LATITUDE = 85;

/**
 * A stored box as MapLibre's bounds, a crossing one measured in [0, 360] space
 * and one that goes on over a pole held to where the map ends, and how far in its size lets
 * the camera go.
 */
export function boxToFrame([west, south, east, north]: [number, number, number, number]): {
  bounds: [[number, number], [number, number]];
  maxZoom: number;
} {
  const shiftedEast = west > east ? east + 360 : east;
  const lngSpan = shiftedEast - west;
  const latSpan = north - south;
  let maxZoom = 12;
  if (lngSpan > 100 || latSpan > 50) maxZoom = 4;
  else if (lngSpan > 50 || latSpan > 30) maxZoom = 6;
  // A box wholly past the last latitude, as the South Pole's own point is, stays as it is.
  const from = north > -LAST_LATITUDE ? Math.max(south, -LAST_LATITUDE) : south;
  const to = south < LAST_LATITUDE ? Math.min(north, LAST_LATITUDE) : north;
  return { bounds: [[west, from], [shiftedEast, to]], maxZoom };
}

/** How a map stands wherever it is taken to: a turn or a tilt is of the ground the reader gave it over (#3701). */
export const NORTH_UP = { bearing: 0, pitch: 0 } as const;

/**
 * Smart bounds fitting that handles antimeridian-crossing regions.
 *
 * The bbox uses the convention [west, south, east, north] where west > east
 * indicates the region crosses the antimeridian. MapLibre's `cameraForBounds`
 * does not handle that on its own, so a crossing box needs its `anchorPoint`
 * passed with it: the camera goes there, and the zoom comes from the box
 * measured in [0, 360] space.
 *
 * For very large regions (continent-scale), zoom is floored at `minZoom`,
 * 1 by default, to avoid showing the entire globe for one region. A box over a
 * pole has no such floor.
 */
export function smartFitBounds(
  mapLike: MapLike,
  bbox: [number, number, number, number], // [west, south, east, north]
  options: FrameOptions & { anchorPoint?: [number, number] | null } = {}
) {
  const { padding = 50, duration = 500, anchorPoint, minZoom = 1 } = options;
  const shown = options.onAGlobe ? onAGlobe(bbox) : bbox;
  const crossesAntimeridian = bbox[0] > bbox[2];
  const { bounds, maxZoom: sizeMaxZoom } = boxToFrame(shown);
  const effectiveMaxZoom = options.maxZoom ?? sizeMaxZoom;

  // The globe counts the latitude into the zoom: near a pole, zoom 1 shows a part of Antarctica (#3816).
  const floor = Math.max(-bbox[1], bbox[3]) > LAST_LATITUDE ? 0 : minZoom;

  const map = 'getMap' in mapLike ? mapLike.getMap() : mapLike;

  if (crossesAntimeridian && anchorPoint) {
    // MapLibre's cameraForBounds doesn't handle antimeridian correctly.
    // Use the pre-computed anchor point as center, and compute zoom from
    // cameraForBounds on a shifted bbox in [0, 360] space.
    const cam = map.cameraForBounds(bounds, { padding, maxZoom: effectiveMaxZoom });
    const zoom = Math.max(floor, cam?.zoom ?? 2);
    // The anchor is the middle of the whole box: a frame cut in the north, or at a pole, has a middle of its own.
    const [[, south], [, north]] = bounds;
    const latitude = south === bbox[1] && north === bbox[3] ? anchorPoint[1] : middleOnTheMap(south, north);
    map.flyTo({ ...NORTH_UP, center: [anchorPoint[0], latitude], zoom, duration });
  } else {
    // Normal region: cameraForBounds works correctly
    const cam = map.cameraForBounds(bounds, { padding, maxZoom: effectiveMaxZoom });

    if (cam && cam.zoom !== undefined) {
      map.flyTo({ ...NORTH_UP, center: cam.center, zoom: Math.max(floor, cam.zoom), duration });
    } else {
      // Fallback: direct fitBounds (shouldn't normally happen)
      map.fitBounds(bounds, { ...NORTH_UP, padding, duration, maxZoom: effectiveMaxZoom });
    }
  }
}

/**
 * Settle a map on the box it opens on, as soon as its style is read and again at the load, where a map
 * that has not moved or turned since is left alone. By the rule the constructor frames a place by (`boxToFrame`):
 * `smartFitBounds` centres a box over the dateline on its anchor and never goes under zoom 1, save over a pole.
 */
export function settleFrame(mapLike: MapLike, box: [number, number, number, number], padding: number): void {
  const { bounds, maxZoom } = boxToFrame(box);
  const stands = () => {
    const [{ lng, lat }, area] = [mapLike.getCenter(), mapLike.getContainer()];
    return JSON.stringify([bounds, padding, lng, lat, mapLike.getZoom(), mapLike.getBearing(), mapLike.getPadding(), area.clientWidth, area.clientHeight]);
  };
  // Asked as the style is read and again at the load: reckoning a globe's frame takes a cheap phone 30 ms.
  if (settledAt.get(mapLike.getContainer()) === stands()) return;
  mapLike.fitBounds(bounds, { padding, maxZoom, duration: 0 });
  settledAt.set(mapLike.getContainer(), stands());
}
/** Where a map stood once it was settled, and on what, by the element it is drawn in. */
const settledAt = new WeakMap<HTMLElement, string>();

/**
 * Frame a shape: measure it with `focusFromGeoJson` and fly with
 * `smartFitBounds`. The one camera call a surface makes for a shape it holds
 * (#672) — a `turf.bbox` handed to `fitBounds` frames the whole world for
 * anything over the dateline, and a hand-rolled min/max is the same
 * measurement under another name. A shape with no coordinates has no frame,
 * and the map is left where it is.
 *
 * A stored region or division carries `focusBbox` and `anchorPoint` already:
 * frame those with `smartFitBounds` directly, and measure nothing.
 */
export function frameGeoJson(
  mapLike: MapLike | null | undefined,
  geojson: GeoJSON.GeoJSON | null | undefined,
  options: FrameOptions = {},
): void {
  if (!mapLike || !geojson) return;
  const focus = focusFromGeoJson(geojson);
  if (!focus) return;
  smartFitBounds(mapLike, focus.bbox, { minZoom: 0, ...options, anchorPoint: focus.anchorPoint });
}

/**
 * Frame the focus the server measured over a whole's places (`focus` on a
 * place's row, #2122) while the surface holds none of them: the same frame
 * `frameGeoJson` measures over the places once they are at hand, so the same
 * zoom floor of 0. The camera goes through the anchor for a box over the
 * antimeridian, so places either side of it are one window rather than the
 * world. Nothing frames a focus that is not there.
 */
export function frameFocus(
  mapLike: MapLike | null | undefined,
  focus: GeoFocus | null | undefined,
  options: FrameOptions = {},
): void {
  if (!mapLike || !focus) return;
  smartFitBounds(mapLike, focus.bbox, { minZoom: 0, ...options, anchorPoint: focus.anchorPoint });
}
