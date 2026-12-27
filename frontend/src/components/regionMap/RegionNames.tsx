/**
 * The names of the regions the list beside the map holds, each spread over its own land in capitals
 * and lying on the globe: the way an atlas letters a country.
 */

import { useEffect, useMemo, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { useTheme } from '@mui/material/styles';
import { useQueries } from '@tanstack/react-query';
import type { RegionVisitHow } from '@tyr/shared/visits';
import { fetchSubregions } from '../../api';
import type { Subregions } from '../../api/client.generated';
import { LAND_FACE } from '../../constants/atlasStyle';
import { useNavigation } from '../../hooks/useNavigation';
import { queryKeys } from '../../api/queryKeys';
import { MAP } from '../../theme/tokens';
import { canWrite, useLettersIn } from './nameFont';

/**
 * A name is read from the smallest of these up, and grows with its land to the largest. They are near each
 * other, as an atlas letters lands of one rank: a wide land spreads its letters and does not swell them.
 */
const SMALLEST = 9;
const LARGEST = 13;
/** One pixel at zoom 0, in Web Mercator metres. */
const METRES_PER_PIXEL = 40075016.7 / 512;
const NEAREST = 22;

/** Where the map is turned to. */
export type Middle = readonly [longitude: number, latitude: number];
/** How far round the globe from its middle a name may stand: past it the land is seen from the side. */
const RIM = 0.6;

const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
/** How much a point faces the reader: 1 in the globe's middle, 0 at the rim. */
const facing = ([lng, lat]: Middle, point: readonly number[]) =>
  sin(lat) * sin(point[1]) + cos(lat) * cos(point[1]) * cos(point[0] - lng);

/** The zoom a name is first large enough to read at: Germany's from afar, Liechtenstein's from close by. */
export function nameReadsFrom(size: number): number {
  return Math.max(0, Math.log2((SMALLEST * METRES_PER_PIXEL) / Math.max(size, 1)));
}

/** How wide a capital is beside its size, on average. */
const LETTER = 0.7;
/** The same in a name of wide ones, so that no line comes out shorter than its name. */
const WIDEST_LETTER = 0.95;
/** The deepest zoom an arc is cut anew for: past it a name is far wider than the window. */
const LAST_ARC = 14;

/** The middle `share` of a line of evenly spaced points; a share over 1 runs straight on past both ends. */
function middleOf(line: readonly (readonly number[])[], share: number): number[][] {
  const last = line.length - 1;
  const at = (along: number) => {
    const from = Math.max(0, Math.min(Math.floor(along * last), last - 1));
    return [0, 1].map(axis => line[from][axis] + (line[from + 1][axis] - line[from][axis]) * (along * last - from));
  };
  const [start, end] = [at(0.5 - share / 2), at(0.5 + share / 2)];
  if (share > 1) return [start, ...line.map(point => [...point]), end];
  return line.map((_, i) => at(0.5 + share * (i / last - 0.5)));
}

/** The least gap a name's letters close up to where its land is still small on the screen. */
const LEAST_GAP = 0.08;
/** The most air between two letters, beside their size: past it they stop reading as one word. */
const MOST_GAP = 1.1;
/** How much of the line its land has room for a name of the largest letters takes. */
const TAKES = 0.62;
/** How much of the air a name keeps from its borders it may give up as it comes in. */
const COMES_CLOSER = 1.3;
/** The zoom a name comes in at: its letters as small as they are read and as close as they go. */
const comesIn = (size: number, spacing: number) => nameReadsFrom((size * COMES_CLOSER * (LETTER + spacing)) / (LETTER + LEAST_GAP));

/**
 * A filter is read at whole zooms only. A name that fits less than `EARLY` past one comes in there, and
 * unless it `ALMOST` fits already it fades in from nothing as the map comes nearer.
 */
const EARLY = 0.6;
const ALMOST = 0.15;

/**
 * A row's line for each whole zoom, as long as the row is there at its largest. MapLibre leaves out a
 * name whose line is shorter than that, and it cuts a longer line at a tile's edge and centres the
 * name on what is left. `length` is the line's own, in Web Mercator metres, as the globe shows it.
 * Letters that would come out too small to read are held at the smallest and stand closer.
 */
function setAtEachZoom(letters: number, size: number, spacing: number, line: readonly (readonly number[])[], length: number) {
  const enters = comesIn(size, spacing);
  const from = Math.max(0, Math.ceil(enters - EARLY));
  return Array.from({ length: Math.max(0, LAST_ARC - from + 1) }, (_, i) => from + i).map(zoom => {
    const own = (size * 2 ** Math.max(zoom, enters)) / METRES_PER_PIXEL;
    const room = (LETTER + spacing) * own;
    const gap = own < SMALLEST ? Math.max(LEAST_GAP, room / SMALLEST - LETTER)
      : Math.min(MOST_GAP, Math.max(spacing, (room * TAKES) / LARGEST - LETTER));
    const wide = LARGEST * letters * (WIDEST_LETTER + gap) * METRES_PER_PIXEL;
    return { zoom, spacing: gap, dawn: enters - zoom > ALMOST ? 0 : 1, line: middleOf(line, wide / (length * 2 ** zoom)) };
  });
}

/** How long a line is on the map, in Web Mercator metres. */
const lengthOf = (line: readonly (readonly number[])[]) => line.slice(1).reduce((sum, [lng, lat], i) =>
  sum + Math.hypot(lng - line[i][0], (lat - line[i][1]) / cos(lat)) * (40075016.7 / 360), 0);

/**
 * The names a globe turned to `middle` has room for. A globe is drawn to Web Mercator's scale at its
 * middle, so a land north or south of it is measured on the ground.
 */
export function regionNames(regions: Subregions, middle: Middle, visits?: ReadonlyMap<number, RegionVisitHow>): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: regions.flatMap(({ id, closed, nameSpot }): GeoJSON.Feature[] => {
      if (closed || !nameSpot || facing(middle, nameSpot.point) < RIM) return [];
      const { point, size, spacing, rows } = nameSpot;
      const shown = cos(point[1]) / cos(middle[1]);
      const longest = Math.max(...rows.map(row => row.text.length));
      return rows.flatMap(({ text, line }) => setAtEachZoom(longest, size * shown, spacing, line, lengthOf(line) * shown)
        .map((set): GeoJSON.Feature => ({
          type: 'Feature', geometry: { type: 'LineString', coordinates: set.line },
          properties: { name: text.toUpperCase(), order: -size, been: visits?.has(id) ?? false, size: (size / METRES_PER_PIXEL) * shown, zoom: set.zoom, spacing: set.spacing, dawn: set.dawn },
        })));
    }),
  };
}

/** How tall the letters may be at a zoom: as the land grows, so do they. */
const letters = (zoom: number): ExpressionSpecification => ['*', ['get', 'size'], 2 ** zoom];

/** How strongly a name shows: from its `dawn` at the zoom it comes in at, to whole at the next. */
const dawning = ['interpolate', ['exponential', 8], ['zoom'], ...Array.from({ length: LAST_ARC + 2 }, (_, zoom) =>
  [zoom, ['case', ['==', ['get', 'zoom'], zoom], ['get', 'dawn'], 1]]).flat()] as unknown as ExpressionSpecification;

function nameLayer(mode: keyof typeof MAP): SymbolLayerSpecification {
  const c = MAP[mode];
  const sizes = Array.from({ length: NEAREST + 1 }, (_, zoom) => [
    zoom, ['max', SMALLEST, ['min', LARGEST, letters(zoom)]] as ExpressionSpecification,
  ]).flat();
  const isThisZooms = ['step', ['zoom'], ['==', ['get', 'zoom'], 0], ...Array.from({ length: LAST_ARC }, (_, i) => [i + 1, ['==', ['get', 'zoom'], i + 1]]).flat()];
  return {
    id: 'region-names',
    type: 'symbol',
    source: 'region-names',
    filter: isThisZooms as unknown as ExpressionSpecification,
    layout: {
      'text-field': ['get', 'name'], 'text-font': LAND_FACE,
      'text-size': ['interpolate', ['exponential', 2], ['zoom'], ...sizes] as unknown as ExpressionSpecification,
      'text-letter-spacing': ['get', 'spacing'], 'text-padding': 1,
      // Each lies inside its own land, so no two meet; a globe's collision boxes are wider than the words.
      'text-allow-overlap': true,
      // The letters lie on the globe and narrow with the land towards its rim; standing up, they read as stuck on.
      'text-pitch-alignment': 'map',
      // A line is gentle as it comes. MapLibre reads its bend at the largest letters, and would drop Sweden's from afar.
      'symbol-placement': 'line-center', 'text-max-angle': 180,
      'symbol-sort-key': ['get', 'order'],
    },
    paint: {
      'text-opacity': dawning,
      'text-color': ['case', ['get', 'been'], c.beenName, c.name],
      'text-halo-color': ['case', ['get', 'been'], c.beenHalo, c.halo], 'text-halo-width': 1, 'text-halo-blur': 0.8,
    },
  };
}

/** From this zoom the world map names the regions one level down: under it they are specks. */
const WORLD_NAMES_ZOOM = 2;
/** A view of more top regions than this is a list of its own, and one read of each would be a burst. */
const MOST_TOP_REGIONS = 12;

/** Whether the map has been brought as near as the world's names ask for; once near, they stay read. */
function useCameNear(asked: boolean): boolean {
  const { current: map } = useMap();
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!map || !asked || near) return undefined;
    const look = () => { if (map.getZoom() >= WORLD_NAMES_ZOOM) setNear(true); };
    look();
    map.on('zoomend', look);
    return () => { map.off('zoomend', look); };
  }, [map, asked, near]);
  return near;
}

/** The middle of the map, in steps coarse enough that a small move letters nothing again. */
const STEP = 5;
function useMiddle(): Middle {
  const { current: map } = useMap();
  const [middle, setMiddle] = useState<Middle>([0, 0]);
  useEffect(() => {
    if (!map) return undefined;
    const look = () => {
      const { lng, lat } = map.getCenter();
      const next: Middle = [Math.round(lng / STEP) * STEP, Math.max(-75, Math.min(75, Math.round(lat / STEP) * STEP))];
      setMiddle(held => (held[0] === next[0] && held[1] === next[1] ? held : next));
    };
    look();
    map.on('moveend', look);
    return () => { map.off('moveend', look); };
  }, [map]);
  return middle;
}

/**
 * The names of the regions under the open one, or, over the whole world, of those under each of its
 * top regions: Europe's countries once the map comes near enough to read them.
 */
export function RegionNames({ parentId, visits }: { parentId: number | null; visits?: ReadonlyMap<number, RegionVisitHow> }) {
  const mode = useTheme().palette.mode;
  const { rootRegions } = useNavigation();
  const near = useCameNear(parentId === null);
  const tops = rootRegions.length <= MOST_TOP_REGIONS ? rootRegions : [];
  const parents = parentId !== null ? [parentId] : tops.filter(region => near && region.hasSubregions).map(region => region.id);
  const regions = useQueries({
    // The list's own reads, under their keys: a top region opened next is already in hand.
    queries: parents.map(id => ({
      queryKey: queryKeys.regions.subregions(id), queryFn: () => fetchSubregions(id), staleTime: 30000,
    })),
    combine: joined,
  });
  const middle = useMiddle();
  const letters = useMemo(() => [...new Set(regions.map(region => region.name.toUpperCase()).join(''))].sort().join(''), [regions]);
  const lettersIn = useLettersIn(letters, '400 48px "Atlas Serif"');
  // Name by name, so a letter still on its way keeps back only the names that need it.
  const written = useMemo(() => regions.filter(region => canWrite(lettersIn, region.name.toUpperCase())), [regions, lettersIn]);
  const data = useMemo(() => regionNames(written, middle, visits), [written, middle, visits]);
  if (data.features.length === 0) return null;
  return (
    <Source id="region-names" type="geojson" data={data} buffer={512}>
      <Layer {...nameLayer(mode)} />
    </Source>
  );
}

/** Declared here so React Query keeps its answer between renders. */
const joined = (reads: { data?: Subregions }[]): Subregions => reads.flatMap(read => read.data ?? []);
