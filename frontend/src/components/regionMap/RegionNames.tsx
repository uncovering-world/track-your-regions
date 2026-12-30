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
import { LAND_FACE, REGION_NAMES_SLOT } from '../../constants/atlasStyle';
import { useNavigation } from '../../hooks/useNavigation';
import { queryKeys } from '../../api/queryKeys';
import { MAP } from '../../theme/tokens';
import { clearOf, spreadRound, townsBeside, type GreatTown, useGreatTowns } from './greatTowns';
import { useInPieces } from './inPieces';
import { type Middle, cos, sin, useMiddle } from './middle';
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

/** How far round the globe from its middle a name may stand: past it the land is seen from the side. */
const RIM = 0.6;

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

/** A `share` of a line of evenly spaced points round its `middle`; a share over 1 runs straight on past both ends. */
function middleOf(line: readonly (readonly number[])[], share: number, middle = 0.5): number[][] {
  const last = line.length - 1;
  const at = (along: number) => {
    const from = Math.max(0, Math.min(Math.floor(along * last), last - 1));
    return [0, 1].map(axis => line[from][axis] + (line[from + 1][axis] - line[from][axis]) * (along * last - from));
  };
  const [start, end] = [at(0.5 - share / 2), at(0.5 + share / 2)];
  if (share > 1) return [start, ...line.map(point => [...point]), end];
  return line.map((_, i) => at(middle + share * (i / last - 0.5)));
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

/** The whole zoom a name is first on the map at. */
const firstZoom = (enters: number) => Math.max(0, Math.ceil(enters - EARLY));

/**
 * A row's line for each whole zoom, as long as the row is there at its largest. MapLibre leaves out a
 * name whose line is shorter than that, and it cuts a longer line at a tile's edge and centres the
 * name on what is left. `length` is the line's own, in Web Mercator metres, as the globe shows it.
 * Letters that would come out too small to read are held at the smallest and stand closer.
 */
function setAtEachZoom(letters: number, size: number, spacing: number, line: readonly (readonly number[])[], length: number) {
  const enters = comesIn(size, spacing);
  const from = firstZoom(enters);
  return Array.from({ length: Math.max(0, LAST_ARC - from + 1) }, (_, i) => from + i).map(zoom => {
    const own = (size * 2 ** Math.max(zoom, enters)) / METRES_PER_PIXEL;
    const room = (LETTER + spacing) * own;
    const gap = own < SMALLEST ? Math.max(LEAST_GAP, room / SMALLEST - LETTER)
      : Math.min(MOST_GAP, Math.max(spacing, (room * TAKES) / LARGEST - LETTER));
    const wide = LARGEST * letters * (WIDEST_LETTER + gap) * METRES_PER_PIXEL;
    return { zoom, spacing: gap, dawn: enters - zoom > ALMOST ? 0 : 1, line: middleOf(line, wide / (length * 2 ** zoom)) };
  });
}

/**
 * The size of the letters, in Web Mercator metres, up to which a region that bears a town's name is that town:
 * Berlin, Hamburg and Tokyo are, the states of São Paulo and Rio de Janeiro are not.
 */
const CITY = 13_000;
/**
 * How near its region such a town stands, as the cosine of 2.5°: there is a Hamburg in New York too, and three
 * Tripolis round one sea. A tile says which way a town faces to some half a degree.
 */
export const BESIDE = 0.999;

/** A piece of a name on its line: a row of it, or one letter of a name that is spread. */
interface Lettered { line: number[][]; text: string; size: number }

/** How long a line is on the map, in Web Mercator metres. */
const lengthOf = (line: readonly (readonly number[])[]) => line.slice(1).reduce((sum, [lng, lat], i) =>
  sum + Math.hypot(lng - line[i][0], (lat - line[i][1]) / cos(lat)) * (40075016.7 / 360), 0);

/**
 * The line without the points that bend it by less than `by` degrees. A name is handed to the map's worker point by
 * point, and most lie on a straight stretch.
 */
export function straightened(line: number[][], by: number): number[][] {
  const [from, to] = [line[0], line[line.length - 1]];
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy) || 1;
  const off = line.map(([x, y]) => Math.abs((x - from[0]) * dy - (y - from[1]) * dx) / length);
  const most = off.reduce((best, here, i) => (here > off[best] ? i : best), 0);
  if (off[most] <= by) return [from, to];
  return [...straightened(line.slice(0, most + 1), by).slice(0, -1), ...straightened(line.slice(most), by)];
}
/** The bend nobody sees, in pixels. */
const UNSEEN = 0.25;

/** Where the names are read from, and what they go round. */
interface Reading { middle: Middle; visits?: ReadonlyMap<number, RegionVisitHow>; towns: readonly GreatTown[] }

/** One region's name at each whole zoom it has room at (`regionNames`). */
function namesOf({ id, name: whole, closed, nameSpot }: Subregions[number], { middle, visits, towns }: Reading): GeoJSON.Feature[] {
  if (closed || !nameSpot || facing(middle, nameSpot.point) < RIM) return [];
  const { point, size, spacing, rows, room } = nameSpot;
  const shown = cos(point[1]) / cos(middle[1]);
  const longest = Math.max(...rows.map(row => row.text.length));
  const each = rows.map(({ line }) => setAtEachZoom(longest, size * shown, spacing, line, lengthOf(line) * shown));
  // Berlin's own name stands for the town, from the zoom it is read at. Fading in, it would leave no room for either.
  const itself = size > CITY ? undefined : towns.find(town => town.name === whole && facing(town.at, point) >= BESIDE);
  const isTown = itself !== undefined;
  const pixelsAt = (zoom: number, metres: number) => (metres * shown * 2 ** zoom) / METRES_PER_PIXEL;
  const [farthest] = each[0];
  if (!farthest) return [];
  const others = townsBeside(towns, [...each.map(sets => sets[0].line), ...rows.map(row => row.line.map(at => [...at]))], {
    zoom: farthest.zoom, shown, letters: LARGEST, room: pixelsAt(farthest.zoom, Math.max(...room)),
  }).filter(town => !isTown || town.name !== whole || facing(town.at, point) < BESIDE);
  const tall = (zoom: number) => Math.max(SMALLEST, Math.min(LARGEST, pixelsAt(zoom, size)));
  // One of several rows is moved with the others, and never spread.
  const alone = rows.length === 1 ? { line: rows[0].line.map(at => [...at]), text: rows[0].text.toUpperCase(), length: lengthOf(rows[0].line) } : null;
  const texts = rows.map(row => row.text.toUpperCase());
  const ownSize = (size / METRES_PER_PIXEL) * shown;
  const movedAt = (zoom: number, i: number): Lettered[] | undefined => clearOf(others, each.map(sets => sets[i].line), {
    zoom, shown, room: [pixelsAt(zoom, room[0]), pixelsAt(zoom, room[1])], letters: tall(zoom),
  })?.map((line, row) => ({ line, text: texts[row], size: ownSize }));
  const spreadAt = (zoom: number): Lettered[] | undefined => {
    if (!alone) return undefined;
    const length = pixelsAt(zoom, alone.length);
    const spread = spreadRound(others, alone.line, { zoom, shown, sizes: [tall(zoom), SMALLEST + 1, SMALLEST], length, count: alone.text.length });
    return spread?.along.map((along, i) => ({ line: middleOf(alone.line, (LARGEST * 1.5) / length, along), text: alone.text[i], size: spread.letters / 2 ** zoom }));
  };
  return each[0].flatMap((set, i): GeoJSON.Feature[] => {
    if (isTown && set.dawn < ALMOST) return [];
    const now = movedAt(set.zoom, i) ?? spreadAt(set.zoom);
    // Where there is room a zoom nearer, the name fades in on the way there.
    const placed = now ?? (isTown ? undefined : movedAt(set.zoom + 1, i)) ?? [];
    return placed.map(({ line, text, size: letterSize }) => ({
      type: 'Feature', geometry: { type: 'LineString', coordinates: straightened(line, (UNSEEN * 360) / (512 * 2 ** (set.zoom + 1))) },
      properties: { whole, name: text, order: -size, been: visits?.has(id) ?? false, size: letterSize, zoom: set.zoom, spacing: set.spacing, dawn: now ? set.dawn : 0, isComing: !now },
    }));
  });
}

/**
 * The names a globe turned to `middle` has room for. A globe is drawn to Web Mercator's scale at its
 * middle, so a land north or south of it is measured on the ground.
 */
export function regionNames(
  regions: Subregions, middle: Middle, visits?: ReadonlyMap<number, RegionVisitHow>, towns: readonly GreatTown[] = [],
): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: regions.flatMap(region => namesOf(region, { middle, visits, towns })) };
}

/** A region that is a city: the whole zooms its name is read at, and where. A town in its way may keep it off one between two others. */
export interface NamedCity { zooms: number[]; point: readonly [longitude: number, latitude: number] }

/** The regions that are cities by the size of their names. */
export const citiesOf = (regions: Subregions) => regions.filter(({ nameSpot }) => nameSpot && nameSpot.size <= CITY);

/** At which whole zooms each region that is itself a city is named on the map, by its name. One the map has no room for has none. */
export function namedFrom(regions: Subregions, middle: Middle, towns: readonly GreatTown[] = []): Map<string, NamedCity> {
  const named = new Map<string, NamedCity>();
  const cities = citiesOf(regions);
  const points = new Map(cities.map(({ name, nameSpot }) => [name, nameSpot!.point]));
  for (const { properties } of regionNames(cities, middle, undefined, towns).features) {
    const { whole, zoom, dawn, isComing } = properties as { whole: string; zoom: number; dawn: number; isComing: boolean };
    // One that fades in is whole a zoom later (`dawn`).
    if (!isComing && dawn === 1) named.set(whole, { zooms: [...new Set(named.get(whole)?.zooms).add(zoom)], point: points.get(whole)! });
  }
  return named;
}

/** How tall the letters may be at a zoom: as the land grows, so do they. */
const letters = (zoom: number): ExpressionSpecification => ['*', ['get', 'size'], 2 ** zoom];

/** How strongly a name shows: from its `dawn` at the zoom it comes in at, to whole at the next. */
const dawning = ['interpolate', ['exponential', 8], ['zoom'], ...Array.from({ length: LAST_ARC + 2 }, (_, zoom) =>
  [zoom, ['case', ['==', ['get', 'zoom'], zoom], ['get', 'dawn'], 1]]).flat()] as unknown as ExpressionSpecification;

/**
 * How strongly a name shows that has room only at the next whole zoom: hardly at all until nearly there. It stands
 * where it will be clear of the towns at that zoom: sooner the land is drawn too small for that, and it would lie on
 * Rome. MapLibre reads such a value at whole zooms only and goes from one to the next by this curve.
 */
const coming = ['interpolate', ['exponential', 1e6], ['zoom'], ...Array.from({ length: LAST_ARC + 2 }, (_, zoom) =>
  [zoom, ['case', ['==', ['get', 'zoom'], zoom], 0, 1]]).flat()] as unknown as ExpressionSpecification;

/** Until it is seen it takes no room from a town. From then on the towns' own names step aside for it. */
const isUnseen = ['step', ['zoom'], true, ...Array.from({ length: LAST_ARC + 1 }, (_, zoom) => [zoom + 0.85, false, zoom + 1, true]).flat()] as unknown as ExpressionSpecification;

export function nameLayer(mode: keyof typeof MAP, isComing = false): SymbolLayerSpecification {
  const c = MAP[mode];
  const sizes = Array.from({ length: NEAREST + 1 }, (_, zoom) => [
    zoom, ['max', SMALLEST, ['min', LARGEST, letters(zoom)]] as ExpressionSpecification,
  ]).flat();
  const isThisZooms = ['step', ['zoom'], ['==', ['get', 'zoom'], 0], ...Array.from({ length: LAST_ARC }, (_, i) => [i + 1, ['==', ['get', 'zoom'], i + 1]]).flat()];
  return {
    id: isComing ? 'region-names-coming' : 'region-names',
    type: 'symbol',
    source: 'region-names',
    filter: ['all', isThisZooms, ['==', ['get', 'isComing'], isComing]] as unknown as ExpressionSpecification,
    layout: {
      'text-field': ['get', 'name'], 'text-font': LAND_FACE,
      'text-size': ['interpolate', ['exponential', 2], ['zoom'], ...sizes] as unknown as ExpressionSpecification,
      'text-letter-spacing': ['get', 'spacing'], 'text-padding': 1,
      // Each lies inside its own land, so no two meet; a globe's collision boxes are wider than the words.
      'text-allow-overlap': true,
      'text-ignore-placement': isComing ? isUnseen : false,
      // The letters lie on the globe and narrow with the land towards its rim; standing up, they read as stuck on.
      'text-pitch-alignment': 'map',
      // A line is gentle as it comes. MapLibre reads its bend at the largest letters, and would drop Sweden's from afar.
      'symbol-placement': 'line-center', 'text-max-angle': 180,
      'symbol-sort-key': ['get', 'order'],
    },
    paint: {
      'text-opacity': isComing ? coming : dawning,
      'text-color': ['case', ['get', 'been'], c.beenName, c.name],
      'text-halo-color': ['case', ['get', 'been'], c.beenHalo, c.halo], 'text-halo-width': 1.6, 'text-halo-blur': 1.2,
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

/** Declared here so React Query keeps its answer between renders. */
const joined = (reads: { data?: Subregions }[]): Subregions => reads.flatMap(read => read.data ?? []);

/**
 * The regions named on the map: those under the open one, or, over the whole world, those under each of
 * its top regions: Europe's countries once the map comes near enough to read them. None where it is undefined.
 */
export function useNamedRegions(parentId: number | null | undefined): Subregions {
  const { rootRegions } = useNavigation();
  const near = useCameNear(parentId === null);
  const tops = rootRegions.length <= MOST_TOP_REGIONS ? rootRegions : [];
  const parents = parentId !== null ? [parentId].filter(id => id !== undefined) : tops.filter(region => near && region.hasSubregions).map(region => region.id);
  return useQueries({
    // The list's own reads, under their keys: a top region opened next is already in hand.
    queries: parents.map(id => ({
      queryKey: queryKeys.regions.subregions(id), queryFn: () => fetchSubregions(id), staleTime: 30000,
    })),
    combine: joined,
  });
}

/** Those of the regions named on the map whose letters are in, name by name: a letter still on its way keeps back only the names that need it. */
export function useWrittenRegions(parentId: number | null | undefined): Subregions {
  const regions = useNamedRegions(parentId);
  const letters = useMemo(() => [...new Set(regions.map(region => region.name.toUpperCase()).join(''))].sort().join(''), [regions]);
  const lettersIn = useLettersIn(letters, '400 48px "Atlas Serif"');
  return useMemo(() => regions.filter(region => canWrite(lettersIn, region.name.toUpperCase())), [regions, lettersIn]);
}

const NONE: Subregions = [];

/** The names of the regions, over everything else that is named. */
export function RegionNames({ parentId, visits }: { parentId: number | null; visits?: ReadonlyMap<number, RegionVisitHow> }) {
  const mode = useTheme().palette.mode;
  const written = useWrittenRegions(parentId);
  const middle = useMiddle();
  const towns = useGreatTowns(written.length > 0);
  const reading = useMemo(() => ({ middle, visits, towns: towns ?? [] }), [middle, visits, towns]);
  const features = useInPieces(towns ? written : NONE, reading, namesOf);
  const data = useMemo((): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features }), [features]);
  if (data.features.length === 0) return null;
  return (
    <Source id="region-names" type="geojson" data={data} buffer={512}>
      <Layer {...nameLayer(mode, true)} beforeId={REGION_NAMES_SLOT} />
      <Layer {...nameLayer(mode)} beforeId={REGION_NAMES_SLOT} />
    </Source>
  );
}
