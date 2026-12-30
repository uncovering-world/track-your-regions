/**
 * The towns whose circle carries their name already, and those whose ring lies under another's circle, where their
 * name would read as a second one of it, by the whole zoom: the map's other names of towns, from afar
 * (`FarTowns.tsx`) and by the streets (`AtlasLayers.tsx`), leave them out. They are drawn by other parts of the map.
 */

import { useSyncExternalStore } from 'react';
import type { ExpressionSpecification } from 'maplibre-gl';
import type { TownMark } from './townMarks';

/** The whole zooms the towns stand for their places at. */
export const TOWNS_FROM = 4;
export const TOWNS_TO = 11;

/** The names by the whole zoom, and the land round the circle of each, since there is a Rome in Georgia too. */
export interface CircledTowns { names: ReadonlyMap<number, readonly string[]>; round: ReadonlyMap<string, GeoJSON.MultiPolygon> }
export const NONE_CIRCLED: CircledTowns = { names: new Map(), round: new Map() };

/** How far from its circle a town's name is still that town's, in degrees: a town under another's circle stands up to half of one off. */
const NEAR = 1;
function around([lng, lat]: TownMark['at']): GeoJSON.Position[][] {
  const wide = NEAR / Math.cos((Math.min(80, Math.abs(lat)) * Math.PI) / 180);
  const [west, east, south, north] = [lng - wide, lng + wide, lat - NEAR, lat + NEAR];
  return [[[west, south], [east, south], [east, north], [west, north], [west, south]].map(point => point.map(side => Math.round(side * 10) / 10))];
}

let circled = NONE_CIRCLED;
const readers = new Set<() => void>();

export function setCircledTowns(marks: readonly TownMark[]) {
  const next = new Map<number, string[]>();
  for (const { zoom, name, covers } of marks) next.set(zoom, [...new Set([...(next.get(zoom) ?? []), name, ...covers])]);
  if (next.size === 0 && circled.names.size === 0) return;
  const spots = new Map<string, Set<TownMark['at']>>();
  for (const { name, covers, at } of marks) [name, ...covers].forEach(one => spots.set(one, (spots.get(one) ?? new Set()).add(at)));
  circled = { names: next, round: new Map([...spots].map(([name, at]) => [name, { type: 'MultiPolygon', coordinates: [...at].map(around) }])) };
  readers.forEach(tell => tell());
}

const subscribe = (tell: () => void) => {
  readers.add(tell);
  return () => { readers.delete(tell); };
};
export const useCircledTowns = () => useSyncExternalStore(subscribe, () => circled);

/** Whether a town of this name has a circle, or lies under one, at the zoom drawn. */
export function isCircled(towns: CircledTowns, name: ExpressionSpecification): ExpressionSpecification | false {
  if (towns.names.size === 0) return false;
  // Every whole zoom has its own answer: a town may lose its circle at one and have it back at the next.
  const zooms = Array.from({ length: TOWNS_TO - TOWNS_FROM + 1 }, (_, i) => TOWNS_FROM + i);
  const isNamed = zooms.flatMap(zoom => [zoom, towns.names.has(zoom) ? ['match', name, towns.names.get(zoom), true, false] : false]);
  const isIts = ['match', name, ...[...towns.round].flatMap(([one, land]) => [one, ['within', land]]), false];
  return ['all', ['step', ['zoom'], false, ...isNamed], isIts] as unknown as ExpressionSpecification;
}
