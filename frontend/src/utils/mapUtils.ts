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
}

/**
 * A stored box as MapLibre's bounds, a crossing one measured in [0, 360] space,
 * and how far in its size lets the camera go.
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
  return { bounds: [[west, south], [shiftedEast, north]], maxZoom };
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
 * 1 by default, to avoid showing the entire globe for one region.
 */
export function smartFitBounds(
  mapLike: MapLike,
  bbox: [number, number, number, number], // [west, south, east, north]
  options: FrameOptions & { anchorPoint?: [number, number] | null } = {}
) {
  const { padding = 50, duration = 500, anchorPoint, minZoom = 1 } = options;
  const [west, south, east, north] = bbox;
  const crossesAntimeridian = west > east;
  const { bounds: shiftedBounds, maxZoom: sizeMaxZoom } = boxToFrame(bbox);
  const effectiveMaxZoom = options.maxZoom ?? sizeMaxZoom;

  const map = 'getMap' in mapLike ? mapLike.getMap() : mapLike;

  if (crossesAntimeridian && anchorPoint) {
    // MapLibre's cameraForBounds doesn't handle antimeridian correctly.
    // Use the pre-computed anchor point as center, and compute zoom from
    // cameraForBounds on a shifted bbox in [0, 360] space.
    const cam = map.cameraForBounds(shiftedBounds, { padding, maxZoom: effectiveMaxZoom });
    const zoom = Math.max(minZoom, cam?.zoom ?? 2);
    map.flyTo({ ...NORTH_UP, center: anchorPoint as [number, number], zoom, duration });
  } else {
    // Normal region: cameraForBounds works correctly
    const cam = map.cameraForBounds(
      [[west, south], [east, north]],
      { padding, maxZoom: effectiveMaxZoom }
    );

    if (cam && cam.zoom !== undefined) {
      const zoom = Math.max(minZoom, cam.zoom);
      map.flyTo({ ...NORTH_UP, center: cam.center, zoom, duration });
    } else {
      // Fallback: direct fitBounds (shouldn't normally happen)
      map.fitBounds(
        [[west, south], [east, north]],
        { ...NORTH_UP, padding, duration, maxZoom: effectiveMaxZoom }
      );
    }
  }
}

/**
 * Settle a map on the box it was built with (`openingView`), once it is loaded, by the rule its
 * constructor framed it by, so the frame does not move: `smartFitBounds` centres a box over the
 * dateline on its anchor and never goes under zoom 1.
 */
export function settleFrame(mapLike: MapLike, box: [number, number, number, number], padding: number): void {
  const { bounds, maxZoom } = boxToFrame(box);
  mapLike.fitBounds(bounds, { padding, maxZoom, duration: 0 });
}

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
