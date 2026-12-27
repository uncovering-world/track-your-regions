/**
 * The names of the water and of the shapes of the land: seas and rivers in the slant and the blue an
 * atlas keeps for water, mountains, deserts and plains in the same slant and a brown of their own.
 */

import { Layer, Source } from 'react-map-gl/maplibre';
import type { ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { useTheme } from '@mui/material/styles';
import { MARTIN_URL } from '../../api/fetchUtils';
import { NAMES_SLOT, STREETS_FROM, WATER_FACE } from '../../constants/atlasStyle';
import { MAP } from '../../theme/tokens';
import { type Middle, cos, sin, useMiddle } from './middle';
import { useNameFont } from './nameFont';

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
 */
export function shapeNames(mode: keyof typeof MAP, [lng, lat]: Middle): SymbolLayerSpecification {
  const c = MAP[mode];
  const enters = ['+', ['get', 'enters'], Math.log2(cos(lat))];
  const facing = ['+', ['*', ['get', 'x'], cos(lat) * cos(lng)], ['*', ['get', 'y'], cos(lat) * sin(lng)], ['*', ['get', 'z'], sin(lat)]];
  const largest = ['match', ['get', 'kind'], 'river', 10.5, 'relief', 14, 17];
  const sizes = zooms.flatMap(zoom => [zoom, ['max', 10.5, ['min', largest, ['*', ['get', 'size'], 2 ** zoom / cos(lat)]]]]);
  const dawning = zooms.flatMap(zoom => [zoom, ['case', ['>', enters, zoom + ALMOST], 0, 1], zoom + 0.7, 1]);
  return {
    id: 'shape-names', type: 'symbol', source: 'shape-names', 'source-layer': 'names', maxzoom: STREETS_FROM,
    filter: ['all', ['>=', facing, RIM], ['<=', enters, ['+', ['zoom'], EARLY]]] as unknown as ExpressionSpecification,
    layout: {
      'text-field': ['get', 'name'], 'text-font': WATER_FACE,
      'text-size': ['interpolate', ['exponential', 2], ['zoom'], ...sizes] as unknown as ExpressionSpecification,
      'text-letter-spacing': ['get', 'spacing'], 'text-padding': 12,
      'text-pitch-alignment': 'map', 'symbol-placement': 'line-center', 'text-max-angle': 180,
      'symbol-sort-key': ['get', 'order'],
    },
    paint: {
      'text-opacity': ['interpolate', ['linear'], ['zoom'], ...dawning] as unknown as ExpressionSpecification,
      'text-color': ['match', ['get', 'kind'], 'relief', c.shape, c.water],
      'text-halo-color': c.halo, 'text-halo-width': 1, 'text-halo-blur': 0.8,
    },
  };
}

/** One letter of each file these names are written with, which asks for the file: the second holds the few they have past plain Latin. */
const LETTERS = 'Aā';

/** They lie under the regions' names and give way to them. */
export function ShapeNames() {
  const { mode } = useTheme().palette;
  const middle = useMiddle();
  if (!useNameFont(LETTERS, 'italic 400 48px "Atlas Serif"')) return null;
  return (
    <Source id="shape-names" type="vector" tiles={[`${MARTIN_URL}/ground-names/{z}/{x}/{y}`]} maxzoom={NAMES_TO}>
      <Layer {...shapeNames(mode, middle)} beforeId={NAMES_SLOT} />
    </Source>
  );
}
