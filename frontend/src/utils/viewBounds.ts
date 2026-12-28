/**
 * A map view, and the one question asked of it: is this point inside?
 *
 * Shared rather than list-local because three unrelated places hold a view — the
 * map publishes one, the experience context carries it, and the list filters by
 * it — and `frontend/src/utils/` is where this repository keeps a helper more
 * than one component needs.
 */

/**
 * A map view. Two different conventions arrive here, and both are answered.
 *
 * - **MapLibre's `getBounds()`** keeps `west <= east` and lets the values leave
 *   `[-180, 180]`: it builds the box with `LngLatBounds.extend`, which assigns
 *   `Math.min`/`Math.max` on longitude, from corners `pointLocation` returns
 *   unwrapped around the transform's centre. A view straddling the dateline is
 *   `{west: 175, east: 185}`, and panning on past it gives `{west: 170, east: 210}`.
 * - **This repository's own boxes** — `focus_bbox`, the `bbox` query parameter —
 *   use `west > east` to say the box crosses the antimeridian (CLAUDE.md
 *   § Antimeridian Handling).
 */
export interface ViewBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/**
 * A map's view as the map publishes it: the box, and the zoom it is drawn at,
 * which says whether a place standing on its outline or line is its pin there
 * or its ground (#2782).
 */
export interface MapView extends ViewBounds {
  zoom: number;
  /** What the map itself shows, where the box was widened past it (`viewWithFarIslands`). */
  shown?: ViewBounds;
  /** Where its middle stands, for a way back to exactly this view. */
  center?: [lng: number, lat: number];
}

/** An exact view in the API's longitude frame, including world copies and views wider than a world. */
export function canonicalViewBounds(view: ViewBounds): ViewBounds {
  const width = view.west <= view.east ? view.east - view.west : view.east + 360 - view.west;
  const wrap = (longitude: number) => (((longitude + 180) % 360) + 360) % 360 - 180;
  return {
    west: width >= 360 ? -180 : wrap(view.west),
    east: width >= 360 ? 180 : wrap(view.west + width),
    south: view.south, north: view.north,
  };
}

type Box = readonly [west: number, south: number, east: number, north: number];

/**
 * The view a region's list answers: the map's own, widened to the whole region while the map shows all
 * of its main land. The map opens such a region on that land (`openingBox`), and its far islands are of
 * it all the same: Portugal's list holds the vineyards of Pico in the Azores, 1,500 km off the map. No region with a main
 * land crosses the 180th meridian (`main_land_box()`), so its boxes run from west to east; the view may
 * stand on another copy of the world.
 */
export function viewWithFarIslands(view: MapView | null, region: { landBbox?: Box; focusBbox?: Box | null } | null): MapView | null {
  const land = region?.landBbox;
  const whole = region?.focusBbox;
  if (!view || !land || !whole) return view;
  const turn = 360 * Math.round(((land[0] + land[2]) / 2 - (view.west + view.east) / 2) / 360);
  const west = view.west + turn;
  const east = view.east + turn;
  if (west > land[0] || east < land[2] || view.south > land[1] || view.north < land[3]) return view;
  if (west <= whole[0] && east >= whole[2] && view.south <= whole[1] && view.north >= whole[3]) return view;
  return {
    ...view,
    shown: view,
    west: Math.min(west, whole[0]), south: Math.min(view.south, whole[1]),
    east: Math.max(east, whole[2]), north: Math.max(view.north, whole[3]),
  };
}

/**
 * Whether a point falls inside the view.
 *
 * The longitude test works in the box's own frame rather than in either
 * convention's: the width is measured from `west` eastwards, and the point is
 * shifted into `[west, west + 360)` before being compared with it. That answers
 * both forms above, and it answers them for coordinates the API returns in
 * `[-180, 180]` while the map reasons in unwrapped ones — a place at `-179` is
 * inside `{west: 175, east: 185}`, and its pin is drawn there, because MapLibre
 * renders world copies.
 *
 * The naive `west <= lng && lng <= east` is what this replaces, and it fails in
 * exactly the case the feature exists for: over the dateline it excludes every
 * real longitude, so the list empties beside a screen full of pins.
 */
export function pointInView(lng: number, lat: number, b: ViewBounds): boolean {
  if (lat < b.south || lat > b.north) return false;
  const width = b.west <= b.east ? b.east - b.west : b.east + 360 - b.west;
  // Zoomed out far enough to see the whole world, or further: every longitude is
  // on screen, and the modulo below would otherwise fold the far edge away.
  if (width >= 360) return true;
  const offset = (((lng - b.west) % 360) + 360) % 360;
  return offset <= width;
}
