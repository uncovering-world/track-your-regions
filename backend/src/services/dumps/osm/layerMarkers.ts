/**
 * The addresses of the listed people's markers, read by the layer's build from
 * what the planet holds within `MARKER_REACH_M` of each (#3462, ADR-0309): the
 * houses, the points with a house number and the named streets. The layer keeps
 * none of them, since nearly every house has an address and the layer answers
 * readers that ask for places. The build cuts them out of what it cuts for the
 * street lines (`nearCut` in `layerBuild.ts`), and once the new layer is in it
 * reads them here, keeps each marker's address (`sync/lifeMarkers/address.ts`)
 * and drops them with the cut.
 *
 * The markers are those of the layer in place before the cut, so a marker new
 * in this build has its address from the next one.
 *
 * The layer stands whether or not any of this succeeds: a failure is a note on
 * the build, and the addresses held stay as the last build wrote them.
 */

import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { readFamousPeople } from '../../famousPeople/people.js';
import { addressOf, type MapObject, type MarkerAddress, type Position, type Surroundings } from '../../sync/lifeMarkers/address.js';
import { replaceMarkerAddresses } from '../../sync/lifeMarkers/addressStore.js';
import { readLifeMarkers } from '../../sync/lifeMarkers/candidates.js';
import type { ReadOptions } from '../read.js';
import { areaNear, extractArea, type Reach } from './layerArea.js';
import { STREET_HIGHWAYS } from './layerStreets.js';
import { OSMIUM, runTool } from './tools.js';

/** Where a marker stands, and the object it is. */
export interface MarkerPoint {
  ref: string;
  lon: number;
  lat: number;
}

/** How far around a marker the map is read for its address. */
const MARKER_REACH_M = 75;

/**
 * How far around a marker the planet is cut for it. An extract takes a way by
 * its nodes, and a straight street has none for a hundred metres: cut within
 * 75 m, Cranachstraße in Berlin is missing beside Rosa Luxemburg's plaque.
 */
const CUT_REACH_M = 150;

/** The cell the markers' polygon is drawn in, in degrees: about 110 m of latitude. */
const MARKER_CELL = 0.001;

/** What the build hands the steps here: where to say a failure, and what stops them. */
type Told = Pick<ReadOptions, 'signal' | 'onNote'>;

function noteKept(options: Told, error: unknown): void {
  options.onNote?.(`the addresses of famous people's markers were not read from this layer, and they keep the last build's: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * The listed people's markers in the layer in place, whose addresses the build
 * reads; none where no layer is. What stands around them is cut out of the
 * extract of the `streets` looked for, so with no street there is no address:
 * the planet is not read for the markers alone.
 */
export async function markersToAddress(streets: number, options: Told): Promise<MarkerPoint[]> {
  try {
    const markers = (await readLifeMarkers(readFamousPeople())).map(({ ref, lon, lat }) => ({ ref, lon, lat }));
    if (markers.length > 0 && streets === 0) throw new Error('no street or square was looked for, and they are cut with those');
    return streets === 0 ? [] : markers;
  } catch (error) {
    noteKept(options, error);
    return [];
  }
}

/** The ground around each marker that the planet is cut by. */
export function markerReach(markers: readonly MarkerPoint[]): Reach[] {
  return markers.map(({ lat, lon }) => ({ lat, lon, reachM: CUT_REACH_M }));
}

/**
 * Cut what stands around the markers from `near`, which holds it whole, and
 * answer the cut, in the directory `work`. A failure is a note and answers
 * null, unless the build itself was stopped.
 */
export async function cutAroundMarkers(near: string, markers: readonly MarkerPoint[], work: string, options: Told): Promise<string | null> {
  const area = areaNear(markerReach(markers), MARKER_CELL);
  if (area === null) return null;
  try {
    // `smart`: a building drawn as a multipolygon comes with every ring.
    return await extractArea(near, area, join(work, 'around-markers'), { strategy: 'smart', signal: options.signal });
  } catch (error) {
    options.signal.throwIfAborted();
    noteKept(options, error);
    return null;
  }
}

/**
 * How `osmium export` writes the cut for `surroundingsIn`: one GeoJSON feature
 * a line, each with the object it is of, `n5891993900` for a node, `w4532022`
 * for a way's line, and `a9064044` for an area.
 */
const MARKER_EXPORT = ['-f', 'geojsonseq', '-x', 'print_record_separator=false', '-u', 'type_id'] as const;

/** A feature as `osmium export` writes it. */
export interface ExportedFeature {
  id: string;
  properties: Record<string, string>;
  geometry:
    | { type: 'Point'; coordinates: Position }
    | { type: 'LineString'; coordinates: Position[] }
    | { type: 'MultiPolygon'; coordinates: Position[][][] };
}

/** The object a feature is of: an area's number is twice its way's, or twice its relation's and one. */
function refOf(id: string): string {
  const number = Number(id.slice(1));
  if (id.startsWith('n')) return `node/${number}`;
  if (id.startsWith('w')) return `way/${number}`;
  return number % 2 === 0 ? `way/${number / 2}` : `relation/${(number - 1) / 2}`;
}

function linesOf(geometry: ExportedFeature['geometry']): Position[][] {
  if (geometry.type === 'Point') return [[geometry.coordinates]];
  return geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates.flat();
}

const HIGHWAYS: ReadonlySet<string> = new Set(STREET_HIGHWAYS);

/**
 * What a feature is to the rule, or null where it is nothing to it. A closed
 * way is written twice, as a line and as an area: a building is its area. A
 * stop named after its street, a point or a platform, is no street.
 */
export function partOf({ properties: tags, geometry }: ExportedFeature): Exclude<keyof Surroundings, 'marker'> | null {
  if (geometry.type === 'Point') return tags['addr:housenumber'] === undefined ? null : 'addressPoints';
  if (geometry.type === 'MultiPolygon' && tags.building !== undefined && tags.building !== 'no') return 'buildings';
  return tags.name !== undefined && HIGHWAYS.has(tags.highway) ? 'streets' : null;
}

type Box = readonly [west: number, south: number, east: number, north: number];

/** The box `lines` fill, a point's being the point. */
function boxOf(lines: readonly (readonly Position[])[]): Box {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of lines.flat()) {
    west = Math.min(west, lon); east = Math.max(east, lon);
    south = Math.min(south, lat); north = Math.max(north, lat);
  }
  return [west, south, east, north];
}

/** The box within `MARKER_REACH_M` of a marker. */
function reachBox({ lat, lon }: MarkerPoint): Box {
  const dLat = MARKER_REACH_M / 111_000;
  const dLon = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

const meet = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** What stands around each marker, by its object, read from the exported features, one a line. */
export async function surroundingsIn(path: string, markers: readonly MarkerPoint[]): Promise<Map<string, Surroundings>> {
  const around = markers.map(marker => ({
    ref: marker.ref, reach: reachBox(marker),
    objects: { marker: null as MapObject | null, buildings: [] as MapObject[], addressPoints: [] as MapObject[], streets: [] as MapObject[] },
  }));
  const byRef = new Map(around.map(marker => [marker.ref, marker]));
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    if (line === '') continue;
    const feature = JSON.parse(line) as ExportedFeature;
    const part = partOf(feature);
    const ref = refOf(feature.id);
    const itself = byRef.get(ref);
    if (part === null && !itself) continue;
    const object: MapObject = { ref, tags: feature.properties, lines: linesOf(feature.geometry) };
    if (itself) itself.objects.marker = object;
    if (part === null) continue;
    const box = boxOf(object.lines);
    for (const { reach, objects } of around) {
      if (meet(box, reach)) objects[part].push(object);
    }
  }
  return new Map(around.map(({ ref, objects }) => [ref, objects]));
}

/** What the build's summary says of `addresses`. */
export function addressesSaid(addresses: readonly MarkerAddress[]): string {
  const count = (kept: (address: MarkerAddress) => boolean) => addresses.filter(kept).length.toLocaleString('en');
  const bare = addresses.filter(({ houseNumber }) => houseNumber === null);
  const named = bare.filter(({ houseName }) => houseName !== null).length.toLocaleString('en');
  return `. ${count(({ houseNumber }) => houseNumber !== null)} of the ${addresses.length.toLocaleString('en')} markers of famous people have a street and a house number. `
    + `${named} more have the name of their house. `
    + `${count(({ readFrom, houseNumber, houseName }) => readFrom !== null && houseNumber === null && houseName === null)} have a street alone, `
    + `and ${count(({ readFrom }) => readFrom === null)} have no address`;
}

/**
 * Read each marker's address from `cut`, what stands around them, and replace
 * the addresses held. Answers what the summary says of them, or nothing where
 * there is no marker or the read failed.
 */
export async function addressesFrom(cut: string, markers: readonly MarkerPoint[], options: Told & { buildId: number; onPhase: (message: string) => void }): Promise<string> {
  options.onPhase('Reading the addresses of famous people\'s markers...');
  try {
    const features = `${cut}.geojsonseq`;
    await runTool(OSMIUM, ['export', cut, ...MARKER_EXPORT, '-o', features, '--overwrite'], { signal: options.signal });
    const around = await surroundingsIn(features, markers);
    if ([...around.values()].every(({ buildings, addressPoints, streets }) => buildings.length + addressPoints.length + streets.length === 0)) {
      throw new Error('the cut holds no house and no street near any of them');
    }
    const addresses = new Map(markers.map(({ ref, lon, lat }) => [ref, addressOf([lon, lat], around.get(ref)!)]));
    await replaceMarkerAddresses(addresses, options.buildId);
    return addressesSaid([...addresses.values()]);
  } catch (error) {
    noteKept(options, error);
    return '';
  }
}
