/**
 * What the maps are drawn on. Every map but the traveller's (`atlasStyle.ts`, a ground of our own)
 * and the satellite view lies on one basemap, which a deployment may choose (ADR-0343): its address
 * and its credit are here, and `utils/basemap.ts` hands it to MapLibre. Nothing here imports the map
 * library, so a page without a map may read the setting.
 */

import type { RasterSourceSpecification, StyleSpecification } from 'maplibre-gl';

/**
 * The credit of whatever is drawn from OpenStreetMap's data (#2350): its attribution guidelines ask
 * for it visible without interaction and linked to the copyright page.
 */
export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

/** The credit of OpenFreeMap's tiles: who serves them, whose schema they follow, whose data they hold. */
export const OPENFREEMAP_ATTRIBUTION =
  `<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> ${OSM_ATTRIBUTION}`;

/** MapLibre's own credit, which its attribution control shows unless told otherwise. */
export const MAPLIBRE_ATTRIBUTION = '<a href="https://maplibre.org/" target="_blank">MapLibre</a>';

const chosenStyle = import.meta.env.VITE_BASEMAP_STYLE_URL?.trim();
const chosenCredit = import.meta.env.VITE_BASEMAP_ATTRIBUTION?.trim();

/** The MapLibre style of the basemap: the deployment's own, or OpenFreeMap's pale Positron. */
export const BASEMAP_STYLE_URL = chosenStyle || 'https://tiles.openfreemap.org/styles/positron';

/** The basemap's credit; none where a deployment names a style and no credit, whose sources then carry their own. */
export const BASEMAP_ATTRIBUTION = chosenCredit || (chosenStyle ? undefined : OPENFREEMAP_ATTRIBUTION);

/**
 * The attribution control of every map drawn on the basemap (#2364). MapLibre adds a source's credit
 * only once the source has loaded, which would widen the corner under the reader, so the credit is
 * named from the map's creation; the source's copy is the same text and is dropped as a duplicate.
 * MapLibre's credit is named beside it, since a custom attribution replaces the default.
 */
export const BASEMAP_ATTRIBUTION_CONTROL = {
  customAttribution: BASEMAP_ATTRIBUTION ? [MAPLIBRE_ATTRIBUTION, BASEMAP_ATTRIBUTION] : [MAPLIBRE_ATTRIBUTION],
};

/**
 * The face of the labels we draw over the basemap. OpenFreeMap serves Noto Sans in Regular, Bold and
 * Italic; a face the style's server lacks is drawn from the reader's own fonts after a failed request.
 */
export const LABEL_FONT = ['Noto Sans Bold'];

/**
 * The basemap's pale ground with nothing on it: under shapes a street would only confuse, and in
 * place of a basemap that does not answer. It names no letters' server, so MapLibre draws the labels
 * from the reader's own fonts.
 */
export const PLAIN_MAP_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: 'background', type: 'background' as const, paint: { 'background-color': '#f2f3f0' } }],
} satisfies StyleSpecification;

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
 * whether a pin stands on the ruins or in the modern town beside them. The
 * basemap is asked for nothing while it is drawn.
 */
export const SATELLITE_MAP_STYLE = {
  version: 8 as const,
  sources: { eox: EOX_IMAGERY_SOURCE },
  layers: [{ id: 'eox-imagery', type: 'raster' as const, source: 'eox' }],
} satisfies StyleSpecification;
