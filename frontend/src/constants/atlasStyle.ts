/**
 * The ground of the traveller's map, drawn as a printed atlas draws it (ADR-0315): relief and sea
 * depths of our own from afar, and from close by the streets, the water and the buildings of a city.
 */

import type { ExpressionSpecification, LayerSpecification, SkySpecification, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { MAP, type MapTokens } from '../theme/tokens';
import { MARTIN_URL } from '../api/fetchUtils';
import { MAPLIBRE_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION } from './mapStyles';

/** The faces the map is lettered in; MapLibre reads the weight and the slant off the first name. */
export const LAND_FACE = ['Atlas Serif Regular', 'Atlas Serif', 'Georgia', 'serif'];
export const WATER_FACE = ['Atlas Serif Italic', 'Atlas Serif', 'Georgia', 'serif'];

/** The deepest zoom the relief is drawn for, and where the streets take over from it. */
const RELIEF_TO = 7;
export const STREETS_FROM = 8;
/**
 * Where the far names end. In the middle of the screen MapLibre takes the tiles of a zoom 0.08 before it, and a
 * layer that ended right there would draw nothing from those.
 */
export const FAR_NAMES_TO = STREETS_FROM + 0.02;
/** Up to here names keep off the dots. From here on streets are named, and a street's name cannot step aside. */
export const DOTS_GIVEN_ROOM_TO = 15;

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
export const REGION_NAMES_SLOT = 'region-names-slot';

/** The source the streets are drawn from (`AtlasStreets`), which only a map brought near asks for. */
export const STREETS = 'streets';

/** The address of the ground's tiles, another one with each release of them. */
export const groundTiles = (of: keyof typeof __GROUND_SUMS__) => `${MARTIN_URL}/ground-${of}/{z}/{x}/{y}?v=${__GROUND_SUMS__[of]}`;

/** The corner's credits from the first frame, so it does not widen as the sources load (#2364). */
export const ATLAS_ATTRIBUTION_CONTROL = { compact: false, customAttribution: [MAPLIBRE_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION] };

const zoomed = (...stops: [number, number | ExpressionSpecification][]): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], ...stops.flat()] as ExpressionSpecification;
const oneOf = (field: string, ...values: string[]): ExpressionSpecification => ['in', ['get', field], ['literal', values]];

/** A city as an old plan shows it: its buildings are the drawing, and a street is what they leave. */
export function streetLayers(mode: keyof typeof MAP): LayerSpecification[] {
  const c: MapTokens = MAP[mode];
  const of = { source: STREETS };
  const layers: LayerSpecification[] = [
    // Under the woods and the parks: a quarter's area in the data runs on under the park it holds, as round the Retiro in Madrid.
    { id: 'towns', type: 'fill', ...of, 'source-layer': 'landuse', filter: oneOf('class', 'residential', 'commercial', 'retail', 'industrial', 'suburb', 'neighbourhood'),
      paint: { 'fill-color': c.town, 'fill-antialias': false, 'fill-opacity': zoomed([8, 0.6], [13, 0.9]) } },
    { id: 'woods', type: 'fill', ...of, 'source-layer': 'landcover', filter: oneOf('class', 'wood', 'forest'),
      paint: { 'fill-color': c.wood, 'fill-antialias': false, 'fill-opacity': zoomed([8, 0.45], [12, 0.8]) } },
    { id: 'parks', type: 'fill', ...of, 'source-layer': 'landcover', filter: oneOf('class', 'grass'), minzoom: 11,
      paint: { 'fill-color': c.wood, 'fill-antialias': false, 'fill-opacity': 0.8 } },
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

/** Where a name may stand `far` letters from its own spot: above, below, beside and at the corners. */
const around = (far: number) => {
  const side = far * 0.7;
  return ['top', [0, far], 'bottom', [0, -far], 'left', [far, 0], 'right', [-far, 0],
    'top-left', [side, side], 'top-right', [-side, side], 'bottom-left', [side, -side], 'bottom-right', [-side, -side]];
};

/**
 * Where a town's name may stand beside its ring, in the order cartographers rank the places: up and to the right,
 * the other corners, straight over and under it, and level with it last, where the two run together. The name of a
 * port lies on the water, at the corner `sea` (`seaward` in `martin/names/names.py`). With `isFree` a name may step
 * farther from a crowd of dots.
 */
const CORNERS = { ne: 'bottom-left', se: 'top-left', nw: 'bottom-right', sw: 'top-right' };
const from = (isFree: boolean, sea?: keyof typeof CORNERS) => (isFree ? [0.45, 1.1, 1.9] : [0.45]).flatMap(far => {
  const places = around(far);
  const at = (...anchors: string[]) => anchors.flatMap(anchor => { const i = places.indexOf(anchor); return places.slice(i, i + 2); });
  const corners = Object.values(CORNERS).sort((a, b) => Number(b === CORNERS[sea ?? 'ne']) - Number(a === CORNERS[sea ?? 'ne']));
  return at(...corners, 'bottom', 'top', 'left', 'right');
});
export const besideRing = (isFree: boolean) =>
  ['match', ['get', 'sea'], ...(['se', 'nw', 'sw'] as const).flatMap(sea => [sea, ['literal', from(isFree, sea)]]), ['literal', from(isFree)]];

/**
 * A name stands on its own spot, and where a dot or another name is there it steps aside, as in an atlas:
 * the nearest free place first. A name that finds none is left out until the map comes closer.
 * It lies on the ground, not on the screen: MapLibre places a name on the screen as if the globe were flat
 * already, and between zooms 8 and 12 that is up to 27 pixels off its spot.
 */
const STEPS_ASIDE = {
  'text-variable-anchor-offset': ['center', [0, 0], ...around(0.4), ...around(1.1), ...around(1.9)] as never,
  'text-justify': 'auto' as const,
  'text-pitch-alignment': 'map' as const,
  'text-rotation-alignment': 'viewport' as const,
};

/**
 * The names of the water, the towns and the streets, from close by. They and the seas' stand apart from
 * the style: MapLibre keeps the first drawing of a letter, so they wait for their face (`AtlasLayers.tsx`).
 */
export function nearNames(mode: keyof typeof MAP): SymbolLayerSpecification[] {
  const c = MAP[mode];
  const of = { type: 'symbol' as const, source: STREETS };
  const name: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  const halo = { 'text-halo-color': c.halo, 'text-halo-width': 1.1, 'text-halo-blur': 0.5 };
  const lakes = { ...of, 'source-layer': 'water_name', filter: ['==', ['geometry-type'], 'Point'] as ExpressionSpecification, paint: { 'text-color': c.water } };
  const lakeName = { 'text-field': name, 'text-font': WATER_FACE, 'text-letter-spacing': 0.06, 'text-max-width': 7 };
  return [
    { id: 'pond-names', ...lakes, minzoom: 15.5, layout: { ...lakeName, 'text-size': 11 } },
    { id: 'river-names', ...of, 'source-layer': 'waterway', filter: oneOf('class', 'river'), minzoom: 9,
      layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': WATER_FACE, 'text-size': 13, 'text-letter-spacing': 0.1, 'symbol-spacing': 420 },
      paint: { 'text-color': c.water, ...halo } },
    // From zoom 14 the tiles name every fountain and pond as they name a lake, with nothing to tell them
    // apart: ten round the Prado. So a water is named while the tiles choose it by its size, and all of
    // them again only among the streets, small and after every other name.
    { id: 'lake-names', ...lakes, minzoom: 9, maxzoom: 14, layout: { ...lakeName, 'text-size': 13 } },
    { id: 'street-names', ...of, 'source-layer': 'transportation_name', minzoom: 15,
      layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Alegreya Sans Medium', 'Alegreya Sans', 'sans-serif'], 'text-size': 12, 'symbol-spacing': 380 },
      paint: { 'text-color': c.border, ...halo, 'text-halo-color': c.road } },
    { id: 'quarter-names', ...of, 'source-layer': 'place', filter: oneOf('class', 'suburb', 'quarter', 'neighbourhood'), minzoom: 12, maxzoom: 16,
      layout: { ...STEPS_ASIDE, 'text-field': name, 'text-font': LAND_FACE, 'text-size': 14, 'text-letter-spacing': 0.1, 'text-max-width': 8 },
      paint: { 'text-color': c.name, 'text-opacity': 0.75, ...halo } },
    { id: 'town-names', ...of, 'source-layer': 'place', filter: ['all', oneOf('class', 'city', 'town', 'village'), ['<=', ['coalesce', ['get', 'rank'], 20], ['step', ['zoom'], 7, 9, 10, 10, 13, 11, 20]]], minzoom: STREETS_FROM, maxzoom: 14,
      layout: { ...STEPS_ASIDE, 'text-field': name, 'text-font': LAND_FACE, 'text-size': zoomed([8, ['match', ['get', 'class'], 'city', 14, 12]], [12, ['match', ['get', 'class'], 'city', 22, 14]]), 'text-max-width': 8 },
      paint: { 'text-color': c.ink, ...halo } },
  ];
}

const atlas = (mode: 'light' | 'dark') => {
  const c = MAP[mode];
  return {
    version: 8 as const,
    projection: { type: 'globe' as const },
    // The rim of air round the globe, gone once the map is near enough to be flat.
    sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, mode === 'light' ? 0.7 : 0.45, 4, 0.3, 6, 0] } as SkySpecification,
    sources: {
      relief: { type: 'raster' as const, tiles: [groundTiles(mode)], tileSize: 512, maxzoom: RELIEF_TO },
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
      { id: REGION_NAMES_SLOT, type: 'background' as const, layout: { visibility: 'none' as const } },
    ] as LayerSpecification[],
  } satisfies StyleSpecification;
};

/** The traveller's map in each theme; the visited regions and the pins go over it. */
export const ATLAS_MAP_STYLES = { light: atlas('light'), dark: atlas('dark') };

/**
 * One value for every name, written as if each had its own. MapLibre prepares a drawing program for every
 * pattern of values a layer's paint takes from its features, over a tenth of a second each without a video
 * card. The names of regions, seas and towns keep to one pattern, and are drawn with one program.
 */
export const ofEachName = (value: string | number): ExpressionSpecification => ['case', ['has', 'name'], value, value] as ExpressionSpecification;
