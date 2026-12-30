/**
 * The names of the water and of the shapes of the land: seas and rivers in the slant and the blue an
 * atlas keeps for water, mountains, deserts and plains in the same slant and a brown of their own.
 * With them come the water's edges and the rivers, as lines, where the relief is drawn larger than it was made.
 */

import { useMemo } from 'react';
import { Layer, Source } from 'react-map-gl/maplibre';
import type { ExpressionSpecification, LineLayerSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { useTheme } from '@mui/material/styles';
import { FAR_NAMES_TO, groundTiles, HEAT_SLOT, NAMES_SLOT, STREETS_FROM, WATER_FACE } from '../../constants/atlasStyle';
import { ofEach } from '../../constants/paintPattern';
import { MAP } from '../../theme/tokens';
import { TOWNS_TO } from '../experienceMarkers/circledTowns';
import { FarTowns } from './FarTowns';
import { type Middle, cos, facingFrom, useMiddle, useBeenNear } from './middle';
import { canWrite, useLettersIn, useNameFont } from './nameFont';
import { useGreatTowns } from './greatTowns';
import { useTurn } from './inPieces';
import { citiesOf, namedFrom, useWrittenRegions } from './RegionNames';

/** The nearest zoom `martin/names/` draws tiles for. */
const NAMES_TO = 7;
/** How far round the globe from its middle a name may stand: past it its letters are too narrow to read. */
const RIM = 0.45;
/** A filter is read at whole zooms only: a name due less than this past one comes in there, fading in. */
const EARLY = 0.6;
const ALMOST = 0.15;

const zooms = Array.from({ length: STREETS_FROM + 1 }, (_, zoom) => zoom);

/**
 * The names a globe turned to `middle` has room for. What their tiles say of size and zoom is as if
 * each stood on the equator, since a globe is drawn to the scale of its middle (`stands` in `names.py`).
 * `of` is what they name: the seas and lakes take their room before the towns, as in an atlas, where a sea's
 * name can stand nowhere else. The mountains and the rivers take what the great towns leave.
 */
export function shapeNames(mode: keyof typeof MAP, [lng, lat]: Middle, of: 'water' | 'land'): SymbolLayerSpecification {
  const c = MAP[mode];
  const enters = ['+', ['get', 'enters'], Math.log2(cos(lat))];
  const largest = ['match', ['get', 'kind'], 'river', 10.5, 'relief', 14, 17];
  const sizes = zooms.flatMap(zoom => [zoom, ['max', 10.5, ['min', largest, ['*', ['get', 'size'], 2 ** zoom / cos(lat)]]]]);
  const dawning = zooms.flatMap(zoom => [zoom, ['case', ['>', enters, zoom + ALMOST], 0, 1], zoom + 0.7, 1]);
  return {
    id: `${of}-names`, type: 'symbol', source: 'shape-names', 'source-layer': 'names', maxzoom: FAR_NAMES_TO,
    filter: ['all', [of === 'water' ? '==' : '!=', ['get', 'kind'], 'water'], ['>=', facingFrom([lng, lat]), RIM], ['<=', enters, ['+', ['zoom'], EARLY]]] as unknown as ExpressionSpecification,
    layout: {
      'text-field': ['get', 'name'], 'text-font': WATER_FACE,
      'text-size': ['interpolate', ['exponential', 2], ['zoom'], ...sizes] as unknown as ExpressionSpecification,
      'text-letter-spacing': ['get', 'spacing'], 'text-padding': of === 'water' ? 12 : 3,
      'text-pitch-alignment': 'map', 'symbol-placement': 'line-center', 'text-max-angle': 180,
      'symbol-sort-key': ['get', 'order'],
    },
    paint: {
      'text-opacity': ['interpolate', ['linear'], ['zoom'], ...dawning] as unknown as ExpressionSpecification,
      'text-color': ['match', ['get', 'kind'], 'relief', c.shape, c.water],
      'text-halo-color': ofEach(c.halo), 'text-halo-width': 1, 'text-halo-blur': 0.8,
    },
  };
}

/**
 * The picture of zoom 6 holds no line (`LINES_FROM` in `draw.py`). A raster is shown from half a zoom before its
 * own, and in the middle of the screen MapLibre asks for it 0.08 sooner still (`createCalculateTileZoomFunction`).
 */
const LINES_FROM = 5.4;
/** Past the streets' first zoom these lines give way to the streets' own water, once that has had time to come. */
const LINES_TO = STREETS_FROM + 0.6;

/** The coasts, the lakes' edges and the rivers from where the picture leaves them out to where the streets bring theirs. */
export function waterLines(mode: keyof typeof MAP): LineLayerSpecification[] {
  const c = MAP[mode];
  const of = { type: 'line' as const, source: 'shape-names', 'source-layer': 'lines', minzoom: LINES_FROM, maxzoom: LINES_TO };
  const leaving = (strength: number) => ['interpolate', ['linear'], ['zoom'], STREETS_FROM, strength, LINES_TO, 0] as ExpressionSpecification;
  const wide = (great: number, middling: number, small: number) => ['step', ['get', 'rank'], great, 3, middling, 6, small];
  return [
    { id: 'river-lines', ...of, filter: ['==', ['get', 'kind'], 'river'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': c.river, 'line-opacity': leaving(0.9),
        'line-width': ['interpolate', ['linear'], ['zoom'], LINES_FROM, wide(1.9, 1.3, 0.7), STREETS_FROM, wide(1.6, 1.2, 0.9)] as unknown as ExpressionSpecification,
      } },
    { id: 'shore-lines', ...of, filter: ['!=', ['get', 'kind'], 'river'], layout: { 'line-join': 'round' },
      paint: { 'line-color': c.shore, 'line-opacity': leaving(0.8), 'line-width': 1 } },
  ];
}

/** One letter of each file these names are written with, which asks for the file: the second holds the few they have past plain Latin. */
const LETTERS = 'Aā';
const PLAIN = 'A';
/** The first zoom of a town whose name needs the second file, İzmir: the whole world is drawn without it. */
const RARE_FROM = 3;

/** They lie under the names of the regions listed beside the map, those under `parentId`, and give way to them. */
export function ShapeNames({ parentId }: { parentId?: number | null }) {
  const { mode } = useTheme().palette;
  const middle = useMiddle();
  const hasShapes = useNameFont(LETTERS, 'italic 400 48px "Atlas Serif"');
  const townLetters = useLettersIn(useBeenNear(RARE_FROM) ? LETTERS : PLAIN, '400 48px "Atlas Serif"');
  // A town gives way to its region only once the region's own letters are in.
  const regions = useWrittenRegions(parentId);
  const cities = useMemo(() => citiesOf(regions), [regions]);
  const towns = useGreatTowns(cities.length > 0);
  // Nor before the towns are in, which the regions' names wait for: until then its own name is the only one.
  const named = useMemo(() => namedFrom(towns ? cities : [], middle, towns), [cities, middle, towns]);
  // The map with its regions comes first, and its names in a task of their own.
  const isTurn = useTurn(1);
  if (!isTurn) return null;
  return (
    <Source id="shape-names" type="vector" tiles={[groundTiles('names')]} maxzoom={NAMES_TO}>
      {/* Drawn as nothing: it keeps the towns' tiles on the map for the circles of places (`townMarks`) past the zoom their names leave at. */}
      {parentId === undefined && <Layer id="towns-held" type="circle" source-layer="towns" maxzoom={TOWNS_TO} paint={{ 'circle-opacity': 0 }} beforeId={HEAT_SLOT} />}
      {waterLines(mode).map(layer => <Layer key={layer.id} {...layer} beforeId={HEAT_SLOT} />)}
      {hasShapes && <Layer {...shapeNames(mode, middle, 'land')} beforeId={NAMES_SLOT} />}
      {hasShapes && <Layer {...shapeNames(mode, middle, 'water')} beforeId={NAMES_SLOT} />}
      {canWrite(townLetters, PLAIN) && <FarTowns hasRare={canWrite(townLetters, LETTERS)} under={hasShapes ? { great: 'water-names', small: 'land-names' } : { great: NAMES_SLOT, small: NAMES_SLOT }} mode={mode} middle={middle} named={parentId === undefined ? undefined : named} />}
    </Source>
  );
}
