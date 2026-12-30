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

export type CircledTowns = ReadonlyMap<number, readonly string[]>;

let circled: CircledTowns = new Map();
const readers = new Set<() => void>();

export function setCircledTowns(marks: readonly TownMark[]) {
  const next = new Map<number, string[]>();
  for (const { zoom, name, covers } of marks) next.set(zoom, [...new Set([...(next.get(zoom) ?? []), name, ...covers])]);
  if (next.size === 0 && circled.size === 0) return;
  circled = next;
  readers.forEach(tell => tell());
}

const subscribe = (tell: () => void) => {
  readers.add(tell);
  return () => { readers.delete(tell); };
};
export const useCircledTowns = () => useSyncExternalStore(subscribe, () => circled);

/** Whether a town of this name has a circle, or lies under one, at the zoom drawn. */
export function isCircled(towns: CircledTowns, name: ExpressionSpecification): ExpressionSpecification | false {
  if (towns.size === 0) return false;
  const zooms = [...towns].sort(([a], [b]) => a - b);
  const last = zooms[zooms.length - 1][0];
  return ['step', ['zoom'], false, ...zooms.flatMap(([zoom, names]) => [zoom, ['match', name, names, true, false]]), last + 1, false] as unknown as ExpressionSpecification;
}
