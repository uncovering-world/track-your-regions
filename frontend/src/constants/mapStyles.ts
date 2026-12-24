/**
 * Shared map styles for MapLibre GL components. `MAP_STYLE` is the style of
 * every map that imports it — Map mode through react-map-gl, and Discover's
 * own `maplibregl.Map` — so a glyph URL or a basemap changed here reaches all
 * of them. A map that declares a style of its own is not reached.
 */

import type { RasterLayerSpecification, RasterSourceSpecification, StyleSpecification } from 'maplibre-gl';
import { MAP } from '../theme/tokens';

/**
 * The credit OpenStreetMap's tiles carry on every map that draws them (#2350):
 * the tile usage policy asks for it clearly on the map, and the attribution
 * guidelines ask for it visible without interaction and linked to the
 * copyright page. MapLibre's attribution control shows a source's
 * `attribution`, so a map that draws these tiles keeps that control on.
 */
export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

/** MapLibre's own credit, which its attribution control shows unless told otherwise. */
export const MAPLIBRE_ATTRIBUTION = '<a href="https://maplibre.org/" target="_blank">MapLibre</a>';

/**
 * The attribution control of every map that draws `OSM_RASTER_SOURCE` (#2364).
 * MapLibre adds a source's credit to the control only once the source has
 * loaded, so the corner widened under the reader on every map, a layout shift
 * of its own. Named here from the map's creation, the credit is in the corner
 * from the first frame; when the source loads, MapLibre drops its copy as a
 * duplicate, and the text does not change. MapLibre's credit is named beside
 * it, since a custom attribution replaces the default.
 */
export const OSM_ATTRIBUTION_CONTROL = { customAttribution: [MAPLIBRE_ATTRIBUTION, OSM_ATTRIBUTION] };

/** OpenStreetMap's standard tiles, with their credit: the one source every map that draws them uses. */
export const OSM_RASTER_SOURCE: RasterSourceSpecification = {
  type: 'raster',
  tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
  tileSize: 256,
  attribution: OSM_ATTRIBUTION,
};

export const MAP_STYLE = {
  version: 8 as const,
  glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
  sources: {
    osm: OSM_RASTER_SOURCE,
  },
  layers: [{ id: 'osm-tiles', type: 'raster' as const, source: 'osm' }],
} satisfies StyleSpecification;

/**
 * `MAP_STYLE` drawn muted, for a map whose own marks are the point: the point
 * dialog's pins and their labels (#2273). OpenStreetMap's standard tiles at
 * full colour wear crosses, cafés and hotel icons the size of a pin's label;
 * faded and greyed they stay readable as streets and squares, and the pins are
 * the strongest marks on the map.
 */
export const MUTED_MAP_STYLE = {
  ...MAP_STYLE,
  layers: [{
    id: 'osm-tiles', type: 'raster' as const, source: 'osm',
    paint: { 'raster-saturation': -0.7, 'raster-contrast': -0.15, 'raster-brightness-min': 0.12 },
  }],
} satisfies StyleSpecification;

/** The street tiles laid thin over a ground of the theme's own, which tints them. */
const calm = (ground: string, paint: RasterLayerSpecification['paint']) => ({
  ...MAP_STYLE,
  layers: [
    { id: 'ground', type: 'background' as const, paint: { 'background-color': ground } },
    { id: 'osm-tiles', type: 'raster' as const, source: 'osm', paint },
  ],
}) satisfies StyleSpecification;

/**
 * `MAP_STYLE` for the traveller's map, where the visited regions are the
 * strongest colour (ADR-0314): the same tiles, faded and greyed. The dark
 * theme's brightness runs from light to dark, which turns the tiles over, so
 * their streets and names stand light on a dark ground.
 */
export const CALM_MAP_STYLES = {
  light: calm(MAP.light.land, { 'raster-saturation': -0.65, 'raster-opacity': 0.72 }),
  dark: calm(MAP.dark.land, {
    'raster-saturation': -1, 'raster-opacity': 0.5, 'raster-brightness-min': 1, 'raster-brightness-max': 0,
  }),
};

/**
 * EOX's Sentinel-2 cloudless mosaic of 2025, with the credit its licence asks
 * for (CC BY-NC-SA 4.0: the maker, the Copernicus data it is made of, the
 * licence), on a non-commercial product only (ADR-0186). About 10 m a pixel:
 * a tell, a walled town or an excavated field reads from it, a single building
 * does not, so its tiles stop at zoom 14 and MapLibre draws them larger past it.
 */
export const EOX_ATTRIBUTION =
  '<a href="https://cloudless.eox.at" target="_blank" rel="noopener noreferrer">EOxCloudless 2025</a> by EOX IT Services GmbH'
  + ' (contains modified Copernicus Sentinel data 2025),'
  + ' <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-SA 4.0</a>';

const EOX_IMAGERY_SOURCE: RasterSourceSpecification = {
  type: 'raster',
  tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg'],
  tileSize: 256,
  maxzoom: 14,
  attribution: EOX_ATTRIBUTION,
};

/**
 * The ground from above, for the point dialog's satellite view (#2204):
 * whether a pin stands on the ruins or in the modern town beside them. No
 * OpenStreetMap tile is asked for while it is drawn.
 */
export const SATELLITE_MAP_STYLE = {
  version: 8 as const,
  glyphs: MAP_STYLE.glyphs,
  sources: { eox: EOX_IMAGERY_SOURCE },
  layers: [{ id: 'eox-imagery', type: 'raster' as const, source: 'eox' }],
} satisfies StyleSpecification;
