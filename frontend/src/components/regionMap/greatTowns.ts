/**
 * The large towns of the map, and the room the regions' names leave them: an atlas prints a town where it
 * stands, and moves the name of the land round it.
 */

import { useEffect, useState } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import type { MapSourceDataEvent } from 'maplibre-gl';
import { cos } from './middle';

/** The tiles that hold the names (`martin/names/`), as the map calls them. */
export const NAMES_SOURCE = 'shape-names';
/**
 * The least of the great towns, by the order they take their room in (`order` in `martin/names/names.py`): one of
 * some 560,000 people, or a capital. A small town that stands alone may come in as soon, and is not one. Where a
 * region's name and such a town have no room for both, the town stays and the name waits for a nearer zoom; at the
 * very zoom the town comes in at (`LATER`) it is the town that waits, so Europe names Italy before Rome.
 */
export const GREAT = 450;
const LATER = 0.5;
/** The least town a region's name steps off, by the zoom it comes in at: one of some 300,000 people, or a smaller one that stands alone. */
const LEAST = 5;

/** A town comes in this long before its own zoom, as its tile has it (`EARLY` in `martin/names/names.py`). */
export const EARLY = 0.5;

export interface GreatTown { name: string; at: readonly [longitude: number, latitude: number]; enters: number; order: number }
/** Whether a region's name waits or is spread for such a town at a zoom. */
const isGreat = ({ enters, order }: GreatTown, zoom: number) => order <= GREAT && enters <= zoom - LATER;
type Line = number[][];

/**
 * How far a name keeps from a town, up and down, in pixels: half the box MapLibre holds a town's name in, and half
 * the name's own, beside the size of its letters.
 */
const clearance = (letters: number) => 9.6 + 0.6 * letters;
/** How far the ring reaches from its middle, with some air. The town's name takes whichever side of it is free. */
const RING = 8;
/** How far over the edge of its land a name may reach, in pixels: less than half a letter. */
const OVER = 3;

const pixels = (scale: number) => {
  const down = (lat: number) => -(Math.asinh(Math.tan((lat * Math.PI) / 180)) * 180) / Math.PI;
  return ([lng, lat]: readonly number[]) => [lng * scale, down(lat) * scale] as const;
};

/**
 * The towns near enough to a name's lines to move it at `zoom` or closer by, `room` being how far it may move there
 * in pixels. Without this every name is held against every town the map has met, some thousands after a long look round.
 */
export function townsBeside(towns: readonly GreatTown[], lines: readonly Line[], { zoom, shown, letters, room }: { zoom: number; shown: number; letters: number; room: number }): readonly GreatTown[] {
  const at = pixels(((512 * 2 ** zoom) / 360) * shown);
  const held = lines.map(line => line.map(at));
  // A town is held against the nearest point of a line, so it may stand as far off as two of them are apart.
  const step = Math.max(0, ...held.flatMap(line => line.slice(1).map(([x, y], i) => Math.hypot(x - line[i][0], y - line[i][1]))));
  const far = room + OVER + clearance(letters) + RING + step;
  const [xs, ys] = [0, 1].map(side => held.flatMap(line => line.map(point => point[side])));
  const [west, east, north, south] = [Math.min(...xs) - far, Math.max(...xs) + far, Math.min(...ys) - far, Math.max(...ys) + far];
  return towns.filter((town) => {
    const [x, y] = at(town.at);
    return x >= west && x <= east && y >= north && y <= south;
  });
}

/** Where along its line a name begins and ends: a line is cut for the largest letters, and runs on past smaller ones. */
const lettersOf = (line: number[][]) => {
  const [start, end] = [line[0][0], line[line.length - 1][0]];
  return [start + (end - start) * 0.12, end - (end - start) * 0.12];
};

/**
 * The rows of a region's name moved together off the towns under them, at a whole zoom. The greatest town is
 * cleared first, then each next one there is still room to clear; the rest give way to the name. Where the
 * land has no room even beside a great town, there is no such place: the name is spread round it (`spreadRound`).
 * `shown` is how large the land is drawn beside the flat map of that zoom, `letters` how tall the
 * name's letters are, and `room` how far up and down the name may move with its middle line in its land, in pixels of that zoom.
 */
export function clearOf(
  towns: readonly GreatTown[], rows: Line[],
  { zoom, shown, letters, room }: { zoom: number; shown: number; letters: number; room: readonly [up: number, down: number] },
): Line[] | null {
  const [up, down] = [room[0] + OVER, room[1] + OVER];
  const clear = clearance(letters);
  const scale = ((512 * 2 ** zoom) / 360) * shown;
  const at = pixels(scale);
  const first = rows[0];
  const [start, end] = [at(first[0]), at(first[first.length - 1])];
  const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
  // Along the name and across it, so that a slanting name moves off its own line.
  const turned = ([x, y]: readonly [number, number]) => [x * Math.cos(angle) + y * Math.sin(angle), y * Math.cos(angle) - x * Math.sin(angle)];
  const lines = rows.map(row => row.map(point => turned(at(point))));
  let under: number[] = [];
  let move = 0;
  for (const town of towns) {
    if (town.enters > zoom + EARLY) continue;
    const [along, across] = turned(at(town.at));
    // How far down from each row, where it passes the town, the town stands.
    const heights = lines.flatMap(line => {
      const [from, to] = lettersOf(line);
      if (along + RING < from || along - RING > to) return [];
      const near = line.reduce((best, point) => (Math.abs(point[0] - along) < Math.abs(best[0] - along) ? point : best));
      return [across - near[1]];
    }).filter(off => off > -up - clear && off < down + clear);
    if (heights.length === 0) continue;
    const all = [...under, ...heights];
    const isClear = (by: number) => by >= -up && by <= down && all.every(off => Math.abs(off - by) >= clear - 0.001);
    const found = [0, ...all.flatMap(off => [off - clear, off + clear])].filter(isClear).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    if (found !== undefined) [under, move] = [all, found];
    else if (isGreat(town, zoom)) return null;
  }
  if (move === 0) return rows;
  return rows.map(row => row.map(([lng, lat]) => [lng - (move * Math.sin(angle)) / scale, lat - (move * Math.cos(angle) * cos(lat)) / scale]));
}

/** The most the letters are spread, from the middle of one to the middle of the next, beside their size. */
const WIDEST = 2.6;

/**
 * Where the letters of a name of one row stand along the land's line when it is spread so that the great towns on
 * the line fall between two of them, as an atlas letters a small land round its capital: each as a share of the
 * line, and how tall they are: the first of `sizes` there is room for. Null where the land is too short for the
 * least of them. `length` is the line's in pixels, `count` how many letters.
 */
export function spreadRound(
  towns: readonly GreatTown[], line: Line,
  { zoom, shown, sizes, length, count }: { zoom: number; shown: number; sizes: readonly number[]; length: number; count: number },
): { letters: number; along: number[] } | null {
  const at = pixels(((512 * 2 ** zoom) / 360) * shown);
  const points = line.map(at);
  const on = towns.filter(town => isGreat(town, zoom)).flatMap(town => {
    const [x, y] = at(town.at);
    // The nearest spot of the line, on whichever stretch between two of its points that is.
    const [away, along] = points.slice(1).map(([toX, toY], i) => {
      const [fromX, fromY] = points[i];
      const [dx, dy] = [toX - fromX, toY - fromY];
      const part = Math.max(0, Math.min(1, ((x - fromX) * dx + (y - fromY) * dy) / (dx * dx + dy * dy || 1)));
      return [Math.hypot(fromX + part * dx - x, fromY + part * dy - y), i + part];
    }).reduce((best, spot) => (spot[0] < best[0] ? spot : best));
    return away < clearance(sizes[0]) ? [(along / (line.length - 1)) * length] : [];
  });
  if (on.length === 0) return null;
  for (const [letters, wider] of sizes.flatMap(size => [[size, 1], [size, 1.15], [size, 1.3]])) {
    const least = letters * 0.7 + 2 * RING;
    const pitch = least * wider;
    if (pitch > letters * WIDEST) continue;
    const span = (count - 1) * pitch;
    const starts = on.flatMap(town => Array.from({ length: count - 1 }, (_, gap) => town - (gap + 0.5) * pitch))
      .filter(start => start >= letters / 2 - OVER && start + span <= length - letters / 2 + OVER)
      .filter(start => on.every(town => Array.from({ length: count }, (_, i) => start + i * pitch).every(letter => Math.abs(letter - town) >= least / 2 - 0.001)))
      .sort((a, b) => Math.abs(a + span / 2 - length / 2) - Math.abs(b + span / 2 - length / 2));
    if (starts.length > 0) return { letters, along: Array.from({ length: count }, (_, i) => (starts[0] + i * pitch) / length) };
  }
  return null;
}

type TownInTile = { name: string; enters: number; order: number; lng: number; lat: number };

/**
 * The towns held with those a tile brought, the greatest first; the same list where it brought none. A town is known
 * by where it stands: there is a Valencia in Spain and one in Venezuela, and a tile's own point is as rough as its zoom.
 */
export function withTowns(held: readonly GreatTown[], met: readonly TownInTile[]): readonly GreatTown[] {
  const keyOf = (lng: number, lat: number) => `${lng} ${lat}`;
  const known = new Set(held.map(({ at }) => keyOf(at[0], at[1])));
  const more = new Map(met.filter(({ lng, lat }) => !known.has(keyOf(lng, lat)))
    .map(({ name, enters, order, lng, lat }) => [keyOf(lng, lat), { name, enters, order, at: [lng, lat] as const }]));
  return more.size === 0 ? held : [...held, ...more.values()].sort((a, b) => a.order - b.order);
}

/** How long the names wait for the towns' first tiles, in milliseconds: a name in a town's way is better than none. */
const AT_LATEST = 2000;

/**
 * The large towns the map has met so far, those in by zoom 5, the greatest first, or with `least` the smaller ones
 * too. They are read out of the tiles, some hundred points at a time, so only once `isAsked`: the whole world from
 * afar names no region. Undefined until the first tiles are in: laid out sooner, the names would be set twice and
 * jump off the towns.
 */
export function useGreatTowns(isAsked: boolean, least = LEAST): readonly GreatTown[] | undefined {
  const { current: map } = useMap();
  const [towns, setTowns] = useState<readonly GreatTown[]>();
  useEffect(() => {
    if (!map || !isAsked) return undefined;
    const look = (event?: MapSourceDataEvent) => {
      if (event && (event.sourceId !== NAMES_SOURCE || !event.isSourceLoaded)) return;
      if (!map.getSource(NAMES_SOURCE) || !map.isSourceLoaded(NAMES_SOURCE)) return;
      const met = map.querySourceFeatures(NAMES_SOURCE, { sourceLayer: 'towns', filter: ['<=', ['get', 'enters'], least] });
      // A source is loaded before it has asked for its first tile too.
      if (event || met.length > 0) setTowns(held => withTowns(held ?? [], met.map(({ properties }) => properties as TownInTile)));
    };
    look();
    map.on('sourcedata', look);
    const timer = window.setTimeout(() => setTowns(held => held ?? []), AT_LATEST);
    return () => { map.off('sourcedata', look); window.clearTimeout(timer); };
  }, [map, isAsked, least]);
  return towns;
}
