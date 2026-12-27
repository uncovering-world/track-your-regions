/**
 * The ground of the traveller's map, drawn as a printed atlas draws it (ADR-0315): relief and sea
 * depths of our own from afar, and from close by the streets, the water and the buildings of a city.
 */

import type { ExpressionSpecification, LayerSpecification, SkySpecification, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { MAP, type MapTokens } from '../theme/tokens';
import { MARTIN_URL } from '../api/fetchUtils';
import { MAPLIBRE_ATTRIBUTION, OSM_ATTRIBUTION } from './mapStyles';
import { SEAS } from './seas';

/** The faces the map is lettered in; MapLibre reads the weight and the slant off the first name. */
export const LAND_FACE = ['Atlas Serif Regular', 'Atlas Serif', 'Georgia', 'serif'];
export const WATER_FACE = ['Atlas Serif Italic', 'Atlas Serif', 'Georgia', 'serif'];

/** The deepest zoom the relief is drawn for, and where the streets take over from it. */
const RELIEF_TO = 6;
export const STREETS_FROM = 8;

/**
 * Layers that draw nothing and hold a place, in whatever order the rest arrives: from afar the heat lies
 * on the relief, the streets go in over it, then the regions, then the names of the ground, then the
 * world's pins. What names no slot, a region's pins and the regions' names, lies over them all.
 */
export const HEAT_SLOT = 'heat-slot';
export const STREETS_SLOT = 'streets-slot';
export const PLACES_SLOT = 'places-slot';
export const NAMES_SLOT = 'names-slot';
export const PINS_SLOT = 'pins-slot';

/** The source the streets are drawn from (`AtlasStreets`), which only a map brought near asks for. */
export const STREETS = 'streets';

export const STREETS_ATTRIBUTION =
  `<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> ${OSM_ATTRIBUTION}`;

/** The corner's credits from the first frame, so it does not widen as the sources load (#2364). */
export const ATLAS_ATTRIBUTION_CONTROL = { compact: false, customAttribution: [MAPLIBRE_ATTRIBUTION, STREETS_ATTRIBUTION] };

const zoomed = (...stops: [number, number | ExpressionSpecification][]): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], ...stops.flat()] as ExpressionSpecification;
const oneOf = (field: string, ...values: string[]): ExpressionSpecification => ['in', ['get', field], ['literal', values]];

/** A city as an old plan shows it: its buildings are the drawing, and a street is what they leave. */
export function streetLayers(mode: keyof typeof MAP): LayerSpecification[] {
  const c: MapTokens = MAP[mode];
  const of = { source: STREETS };
  const layers: LayerSpecification[] = [
    { id: 'woods', type: 'fill', ...of, 'source-layer': 'landcover', filter: oneOf('class', 'wood', 'forest'),
      paint: { 'fill-color': c.wood, 'fill-antialias': false, 'fill-opacity': zoomed([8, 0.45], [12, 0.8]) } },
    { id: 'parks', type: 'fill', ...of, 'source-layer': 'landcover', filter: oneOf('class', 'grass'), minzoom: 11,
      paint: { 'fill-color': c.wood, 'fill-antialias': false, 'fill-opacity': 0.55 } },
    { id: 'towns', type: 'fill', ...of, 'source-layer': 'landuse', filter: oneOf('class', 'residential', 'commercial', 'retail', 'industrial', 'suburb', 'neighbourhood'),
      paint: { 'fill-color': c.town, 'fill-antialias': false, 'fill-opacity': zoomed([8, 0.6], [13, 0.9]) } },
    { id: 'rivers', type: 'line', ...of, 'source-layer': 'waterway', filter: oneOf('class', 'river', 'canal', 'stream'),
      paint: { 'line-color': c.river, 'line-width': zoomed([8, ['match', ['get', 'class'], 'river', 0.9, 0.3]], [14, ['match', ['get', 'class'], 'river', 3, 1.2]]) } },
    { id: 'water', type: 'fill', ...of, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'],
      paint: { 'fill-color': c.sea, 'fill-outline-color': c.river } },
    { id: 'roads', type: 'line', ...of, 'source-layer': 'transportation', filter: oneOf('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'pedestrian'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': c.road,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'],
          8, ['match', ['get', 'class'], ['motorway', 'trunk'], 1, 'primary', 0.6, 0],
          12, ['match', ['get', 'class'], ['motorway', 'trunk'], 2.4, 'primary', 1.8, ['secondary', 'tertiary'], 1.2, 0.5],
          17, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 16, ['secondary', 'tertiary'], 12, 'service', 4, 8]],
      } },
    { id: 'paths', type: 'line', ...of, 'source-layer': 'transportation', filter: oneOf('class', 'path', 'track'), minzoom: 14,
      paint: { 'line-color': c.buildingEdge, 'line-width': 0.7, 'line-dasharray': [3, 2], 'line-opacity': 0.6 } },
    { id: 'rails', type: 'line', ...of, 'source-layer': 'transportation', filter: oneOf('class', 'rail'), minzoom: 11,
      paint: { 'line-color': c.buildingEdge, 'line-width': 0.8, 'line-opacity': 0.55 } },
    { id: 'buildings', type: 'fill', ...of, 'source-layer': 'building', minzoom: 13,
      paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingEdge, 'fill-opacity': zoomed([13, 0.55], [15, 1]) } },
    { id: 'frontiers', type: 'line', ...of, 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': c.border, 'line-width': 1.2, 'line-dasharray': [4, 1.5, 1, 1.5] } },
  ];
  return layers.map(layer => ({ ...layer, minzoom: Math.max(STREETS_FROM, layer.minzoom ?? 0) }) as LayerSpecification);
}

/**
 * The names of the water, the towns and the streets, from close by. They and the seas' stand apart from
 * the style: MapLibre keeps the first drawing of a letter, so they wait for their face (`AtlasLayers.tsx`).
 */
export function nearNames(mode: keyof typeof MAP): SymbolLayerSpecification[] {
  const c = MAP[mode];
  const of = { type: 'symbol' as const, source: STREETS };
  const name: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  const halo = { 'text-halo-color': c.halo, 'text-halo-width': 1.1, 'text-halo-blur': 0.5 };
  return [
    { id: 'river-names', ...of, 'source-layer': 'waterway', filter: oneOf('class', 'river'), minzoom: 9,
      layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': WATER_FACE, 'text-size': 13, 'text-letter-spacing': 0.1, 'symbol-spacing': 420 },
      paint: { 'text-color': c.water, ...halo } },
    { id: 'lake-names', ...of, 'source-layer': 'water_name', filter: ['==', ['geometry-type'], 'Point'], minzoom: 9,
      layout: { 'text-field': name, 'text-font': WATER_FACE, 'text-size': 13, 'text-letter-spacing': 0.06, 'text-max-width': 7 },
      paint: { 'text-color': c.water } },
    { id: 'street-names', ...of, 'source-layer': 'transportation_name', minzoom: 15,
      layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Alegreya Sans Medium', 'Alegreya Sans', 'sans-serif'], 'text-size': 12, 'symbol-spacing': 380 },
      paint: { 'text-color': c.border, ...halo, 'text-halo-color': c.road } },
    { id: 'quarter-names', ...of, 'source-layer': 'place', filter: oneOf('class', 'suburb', 'quarter', 'neighbourhood'), minzoom: 12, maxzoom: 16,
      layout: { 'text-field': name, 'text-font': LAND_FACE, 'text-size': 14, 'text-letter-spacing': 0.1, 'text-max-width': 8 },
      paint: { 'text-color': c.name, 'text-opacity': 0.75, ...halo } },
    { id: 'town-names', ...of, 'source-layer': 'place', filter: ['all', oneOf('class', 'city', 'town', 'village'), ['<=', ['coalesce', ['get', 'rank'], 20], ['step', ['zoom'], 7, 9, 10, 10, 13, 11, 20]]], minzoom: STREETS_FROM, maxzoom: 14,
      layout: { 'text-field': name, 'text-font': LAND_FACE, 'text-size': zoomed([8, ['match', ['get', 'class'], 'city', 14, 12]], [12, ['match', ['get', 'class'], 'city', 22, 14]]), 'text-max-width': 8 },
      paint: { 'text-color': c.ink, ...halo } },
  ];
}

/** How far apart a sea's letters stand, and the room one takes with its gap, beside its size. */
const SEA_SPACING = 0.32;
const SEA_LETTER = 1.05;
const SEA_LEADING = 1.7;
/** A sea's letters grow with the zoom, up to half as large again as their size. */
const seaGrows = (zoom: number) => 0.8 + 0.7 * Math.max(0, Math.min(1, (zoom - 1) / 5));

/** A sea's name in its rows, each on its parallel, so that it lies on the globe; a line for each whole zoom, as long as the row is there. */
function seaRows([name, lng, lat, size, from]: (typeof SEAS)[number]): GeoJSON.Feature[] {
  const rows = name.length > 9 ? name.split(/ (?=\S+$)/) : [name];
  return Array.from({ length: STREETS_FROM - Math.floor(from) }, (_, i) => Math.floor(from) + i).flatMap(zoom => {
    const degree = 360 / (512 * 2 ** zoom);
    return rows.map((text, row): GeoJSON.Feature => {
      const half = (text.length * SEA_LETTER * size * seaGrows(6) * degree) / 2;
      const along = lat + ((rows.length - 1) / 2 - row) * SEA_LEADING * size * seaGrows(zoom) * degree * Math.cos((lat * Math.PI) / 180);
      return {
        type: 'Feature', properties: { name: text, size, from, zoom },
        geometry: { type: 'LineString', coordinates: Array.from({ length: 13 }, (_, i) => [lng + half * (i / 6 - 1), along]) },
      };
    });
  });
}
const seas: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: SEAS.flatMap(seaRows) };

/** The seas' names, in the slant an atlas keeps for water. */
export const seaNames = (mode: keyof typeof MAP): SymbolLayerSpecification => ({
  id: 'sea-names', type: 'symbol', source: 'seas', maxzoom: STREETS_FROM,
  filter: ['all', ['>=', ['zoom'], ['get', 'from']], ['step', ['zoom'], ['==', ['get', 'zoom'], 0],
    ...Array.from({ length: STREETS_FROM }, (_, i) => [i + 1, ['==', ['get', 'zoom'], i + 1]]).flat()]] as unknown as ExpressionSpecification,
  layout: {
    'symbol-placement': 'line-center', 'text-max-angle': 180, 'text-pitch-alignment': 'map', 'text-allow-overlap': true,
    'text-field': ['get', 'name'], 'text-font': WATER_FACE, 'text-size': zoomed([1, ['*', ['get', 'size'], 0.8]], [6, ['*', ['get', 'size'], 1.5]]),
    'text-letter-spacing': SEA_SPACING,
  },
  paint: { 'text-color': MAP[mode].water },
});

const atlas = (mode: 'light' | 'dark') => {
  const c = MAP[mode];
  return {
    version: 8 as const,
    projection: { type: 'globe' as const },
    // The rim of air round the globe, gone once the map is near enough to be flat.
    sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, mode === 'light' ? 0.7 : 0.45, 4, 0.3, 6, 0] } as SkySpecification,
    sources: {
      relief: { type: 'raster' as const, tiles: [`${MARTIN_URL}/ground-${mode}/{z}/{x}/{y}`], tileSize: 512, maxzoom: RELIEF_TO },
      seas: { type: 'geojson' as const, buffer: 512, data: seas },
    },
    layers: [
      { id: 'ground', type: 'background' as const, paint: { 'background-color': zoomed([5, c.sea as never], [8, c.land as never]) } },
      { id: 'relief', type: 'raster' as const, source: 'relief', maxzoom: 11,
        paint: { 'raster-opacity': zoomed([STREETS_FROM, 1], [10.5, 0]), 'raster-fade-duration': 150 } },
      { id: HEAT_SLOT, type: 'background' as const, layout: { visibility: 'none' as const } },
      { id: STREETS_SLOT, type: 'background' as const, layout: { visibility: 'none' as const } },
      { id: PLACES_SLOT, type: 'background' as const, layout: { visibility: 'none' as const } },
      { id: NAMES_SLOT, type: 'background' as const, layout: { visibility: 'none' as const } },
      { id: PINS_SLOT, type: 'background' as const, layout: { visibility: 'none' as const } },
    ] as LayerSpecification[],
  } satisfies StyleSpecification;
};

/** The traveller's map in each theme; the visited regions and the pins go over it. */
export const ATLAS_MAP_STYLES = { light: atlas('light'), dark: atlas('dark') };
