/**
 * Where a region's name is written on a map, as an atlas letters a land: in capitals spread over it,
 * along its parallel where that serves, and along a gentle arc where the land is long and lies aslant
 * or bends (Sweden, Italy, Argentina).
 *
 * The rules are Eduard Imhof's: a name is spread over the land it names, it is level or on one arc of
 * less than 60 degrees, a slanting name is never straight, and level is kept where both would do.
 *
 * The room inside the land is measured once, as the distance to its edge over a grid. A name is a
 * band as high as its letters, so it fits where every point along its middle line is half a letter
 * and a little more from the edge. The search tries middles, slopes and bends, then moves the best
 * of them in ever smaller steps.
 */

import { createHash } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import type { Subregions } from '../../api/responses/regions.js';

export type NameSpot = NonNullable<Subregions[number]['nameSpot']>;
type Point = [x: number, y: number];

/** How wide a capital is beside the size it is set in, on average. */
const LETTER = 0.7;
/** Between two lines, beside the size of the letters. */
const LEADING = 1.5;
/**
 * How far apart the letters stand, beside their size: an atlas spreads a land's name over the land,
 * so that it reads as the land's and not as a label on it. A short name is spread the most.
 */
const spread = (letters: number) => Math.max(0.2, Math.min(0.6, 6.5 / letters - LETTER));
/** What a name keeps from the edge on each side of its middle line, beside the height of a letter. */
const ROOM = 0.56;
/** Cells along the longer side of the land. */
const CELLS = 56;
const MOST_BEND = 55;
/** A slanting name bends at least this much, or it reads as one that slipped. */
const LEAST_BEND = 24;
/**
 * How much larger a name must be on an arc than level to be set on one: the more, the steeper it runs
 * and the harder it bends, since each costs the reader. A long land asks for little, since a name along
 * it shows how far it reaches: Tirol's and Sweden's bend, and Bavaria's, a round land's, stays level.
 */
const worthIt = ({ slope, bend }: Way, long: number) =>
  1.4 - 0.38 * long + 0.75 * (Math.abs(slope) / 90) ** 2 + 0.1 * (Math.abs(bend) / 60);
/** How many times longer than wide a land is where it begins to count as long, and where it wholly does. */
const [LONGISH, LONG] = [1.5, 2.1];
/** The steepest a name runs: past it the first letters stand on their heads at the arc's end. */
const STEEPEST = 82;

/** A name of fewer letters shows no arc. */
const SHORTEST_BENT = 4;
const ARC_POINTS = 13;
/** Web Mercator's metres from Greenwich to the dateline. */
const HALF_THE_WORLD = 20037508.342789244;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** What a land has room for. */
interface Room {
  /** How far the land is long rather than round, 0 to 1. */
  long: number;
  /** The distance to the land's edge, positive inside it, read between the cells of a grid. */
  at: (x: number, y: number) => number;
  /** The furthest any point of it is from its edge. */
  most: number;
  /** Points to try a name's middle on, the roomiest first. */
  starts: Point[];
}

function roomOf(rings: Point[][]): Room {
  const outer = rings[0];
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of outer) {
    west = Math.min(west, x); east = Math.max(east, x); south = Math.min(south, y); north = Math.max(north, y);
  }
  const cell = Math.max(east - west, north - south) / CELLS || 1;
  const columns = Math.ceil((east - west) / cell) + 1;
  const rows = Math.ceil((north - south) / cell) + 1;
  const edges = rings.map(ring => thinned(ring, cell * 0.4)).filter(ring => ring.length > 2);
  const grid = new Float64Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      grid[row * columns + column] = distance(west + column * cell, south + row * cell, edges);
    }
  }
  const at = (x: number, y: number) => {
    const c = (x - west) / cell;
    const r = (y - south) / cell;
    if (c < 0 || r < 0 || c >= columns - 1 || r >= rows - 1) return -cell;
    const [c0, r0] = [Math.floor(c), Math.floor(r)];
    const [fc, fr] = [c - c0, r - r0];
    const i = r0 * columns + c0;
    return (grid[i] * (1 - fc) + grid[i + 1] * fc) * (1 - fr) + (grid[i + columns] * (1 - fc) + grid[i + columns + 1] * fc) * fr;
  };
  // The cells furthest from an edge, thinned so that each arm of the land offers some.
  const inside = Array.from(grid, (room, i) => ({ room, x: west + (i % columns) * cell, y: south + Math.floor(i / columns) * cell }))
    .filter(({ room }) => room > 0).sort((a, b) => b.room - a.room);
  const starts: Point[] = [];
  const apart = cell * (CELLS / 11);
  for (const { x, y } of inside) {
    if (starts.length < 40 && starts.every(([sx, sy]) => Math.hypot(sx - x, sy - y) >= apart)) starts.push([x, y]);
  }
  return { at, most: inside[0]?.room ?? 0, starts, long: longOf(inside) };
}

/** How far a land is long rather than round, of the points of a grid inside it: by its spread along and across its long axis. */
function longOf(inside: readonly { x: number; y: number }[]): number {
  if (inside.length < 2) return 0;
  const mean = (of: (point: { x: number; y: number }) => number) => inside.reduce((sum, point) => sum + of(point), 0) / inside.length;
  const [mx, my] = [mean(({ x }) => x), mean(({ y }) => y)];
  const [xx, yy, xy] = [mean(({ x }) => (x - mx) ** 2), mean(({ y }) => (y - my) ** 2), mean(({ x, y }) => (x - mx) * (y - my))];
  const [middle, reach] = [(xx + yy) / 2, Math.hypot((xx - yy) / 2, xy)];
  const times = Math.sqrt((middle + reach) / Math.max(middle - reach, 1e-9));
  return Math.max(0, Math.min(1, (times - LONGISH) / (LONG - LONGISH)));
}

/** A ring without the points closer to the last one kept than a grid can tell apart. */
function thinned(ring: Point[], apart: number): Point[] {
  let kept = ring[0];
  return ring.filter((point, i) => {
    if (i > 0 && Math.hypot(point[0] - kept[0], point[1] - kept[1]) < apart) return false;
    kept = point;
    return true;
  });
}

function distance(x: number, y: number, rings: Point[][]): number {
  let inside = false;
  let least = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(least);
}

/** A name's middle line: its middle, its slope there and how far it turns from end to end, in degrees. */
interface Way { x: number; y: number; slope: number; bend: number }

/** A point of the line `along` it from its middle, -0.5 to 0.5 of its `length`. */
function on({ x, y, slope, bend }: Way, length: number, along: number): Point {
  const turn = radians(bend) * along;
  const angle = radians(slope) + turn / 2;
  // The chord from the middle to a point an arc's `turn` away.
  const chord = Math.abs(turn) < 1e-6 ? length * along : (length * along * Math.sin(turn / 2)) / (turn / 2);
  return [x + chord * Math.cos(angle), y + chord * Math.sin(angle)];
}

/** Where a line is measured, its ends and middle first: they are the likeliest to stand out of the land. */
const SAMPLES = [-0.5, 0.5, 0, -0.25, 0.25, -0.375, 0.375, -0.125, 0.125];


/** Whether a name `wide` letter heights long and `high` times a letter high stands on a line inside the land. */
const fits = (at: Room['at'], way: Way, { wide, high }: Shape, size: number) =>
  SAMPLES.every(along => at(...on(way, wide * size, along)) >= ROOM * high * size);

/** How tall such a name can be, between a height that fits and one that does not. */
function tallest(at: Room['at'], way: Way, shape: Shape, low: number, top: number): number {
  let [held, not] = [low, top];
  for (let step = 0; step < 8; step++) {
    const size = (held + not) / 2;
    if (fits(at, way, shape, size)) held = size;
    else not = size;
  }
  return held;
}

/** The lines tried first: level ones, or arcs every fifteen degrees round. */
const LEVEL = [[0, 0]];
const ARCS = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75].flatMap(slope => [-45, -26, 26, 45].map(bend => [slope, bend]));
/** The ways a line is moved to seat it better: along, across, turned, bent. */
const MOVES = [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1]];

/** A name's own proportions: how many letter heights long, how many high, and whether it stays level. */
interface Shape { wide: number; high: number; level: boolean }
interface Setting { way: Way; size: number }

/** What a name is worth where it is set: its size, less what an arc costs the reader. */
const worth = ({ way, size }: Setting, { level }: Shape, long: number) => (level ? size : size / worthIt(way, long));

/** The name set on a line, if it is worth more there than `least`. */
function settingOn({ at, most, long }: Room, shape: Shape, way: Way, least: number): Setting | null {
  const top = most / (ROOM * shape.high);
  const floor = shape.level ? least : least * worthIt(way, long);
  return floor < top && fits(at, way, shape, floor) ? { way, size: tallest(at, way, shape, floor, top) } : null;
}

/** Whether a name may run along such a line at all. */
const mayRun = ({ slope, bend }: Way) =>
  Math.abs(slope) <= STEEPEST && Math.abs(bend) <= MOST_BEND && Math.abs(bend) >= LEAST_BEND;

/** A setting moved, turned and bent in ever smaller steps while that seats the name better. */
function seated(room: Room, shape: Shape, start: Setting): Setting {
  let held = start;
  for (let step = 1; step > 0.05; step *= 0.6) {
    const reach = held.size * step * 1.5;
    for (const [dx, dy, dSlope, dBend] of shape.level ? MOVES.slice(0, 4) : MOVES) {
      const { x, y, slope, bend } = held.way;
      const way = { x: x + dx * reach, y: y + dy * reach, slope: slope + dSlope * 14 * step, bend: bend + dBend * 14 * step };
      if (shape.level || mayRun(way)) held = settingOn(room, shape, way, worth(held, shape, room.long)) ?? held;
    }
  }
  return held;
}

/** The best setting of a name of these proportions in the land, null where no line of it holds one. */
function best(room: Room, shape: Shape): Setting | null {
  const byWorth = (a: Setting, b: Setting) => worth(b, shape, room.long) - worth(a, shape, room.long);
  let found: Setting[] = [];
  for (const [x, y] of room.starts) {
    for (const [slope, bend] of shape.level ? LEVEL : ARCS) {
      const set = settingOn(room, shape, { x, y, slope, bend }, found.length > 0 ? worth(found[0], shape, room.long) * 0.85 : 0);
      if (set) found = [...found, set].sort(byWorth).slice(0, 4);
    }
  }
  return found.map(start => seated(room, shape, start)).sort(byWorth)[0] ?? null;
}

const longest = (rows: readonly string[]) => Math.max(...rows.map(row => row.length));

/** The name in so many rows, broken where they come out most even; null for one that has too few gaps. */
function inRows(name: string, count: number): string[] | null {
  if (count === 1) return [name];
  const ways = [...name.matchAll(/[ -]/g)].flatMap(({ index, 0: gap }) => {
    const rest = inRows(name.slice(index + 1), count - 1);
    return rest ? [[name.slice(0, gap === '-' ? index + 1 : index), ...rest]] : [];
  });
  return ways.sort((a, b) => longest(a) - longest(b))[0] ?? null;
}

/** The spot for a name inside a land's rings, the outer one first, in Web Mercator, where a letter keeps its shape. */
function spotIn(name: string, rings: Point[][]): NameSpot | null {
  if (!rings[0]?.length) return null;
  const room = roomOf(rings);
  // A gap wider than those between the letters is kept at each end, or two neighbours read as one name.
  const wideOf = (letters: number) => letters * (LETTER + spread(letters)) + spread(letters);
  const level = best(room, { wide: wideOf(name.length), high: 1, level: true });
  if (!level) return null;
  let chosen = { ...level, rows: [name], bent: false };
  for (const count of [2, 3]) {
    const rows = inRows(name, count);
    const stacked = rows && best(room, { wide: wideOf(longest(rows)), high: 1 + LEADING * (count - 1), level: true });
    // A row more is a line more to read, so it has to let the letters grow.
    if (stacked && stacked.size > chosen.size * 1.1) chosen = { ...stacked, rows, bent: false };
  }
  if (name.length >= SHORTEST_BENT) {
    const bent = best(room, { wide: wideOf(name.length), high: 1, level: false });
    if (bent && bent.size > chosen.size * worthIt(bent.way, room.long)) chosen = { ...bent, rows: [name], bent: true };
  }
  const { way, size, rows } = chosen;
  const letters = longest(rows);
  const length = letters * (LETTER + spread(letters)) * size;
  const ways = rows.map((_, row) => ({ ...way, y: way.y + ((rows.length - 1) / 2 - row) * LEADING * size }));
  return {
    point: onTheGround([way.x, way.y]), size: Math.round(size), spacing: Math.round(spread(letters) * 100) / 100,
    rows: rows.map((text, row) => (
      { text, line: Array.from({ length: ARC_POINTS }, (_, i) => onTheGround(on(ways[row], length, i / (ARC_POINTS - 1) - 0.5))) })),
    room: roomToMove(room.at, ways, length, size),
  };
}

/**
 * What the middle line of a moved name keeps from the edge, and the most it moves, both beside the size of its letters.
 * A letter may reach over the border, as on a printed map: held whole inside, Occitanie cannot step off Toulouse.
 */
const [KEPT, FARTHEST] = [0.1, 4];
/** The part of a line the letters stand on: a map may set them smaller than the land has room for. */
const LETTERED = 0.75;

/** How far a name's rows may move together across their own line, to each side of it, and stand inside the land. */
function roomToMove(at: Room['at'], rows: readonly Way[], length: number, size: number): [up: number, down: number] {
  const [dx, dy] = [-Math.sin(radians(rows[0].slope)), Math.cos(radians(rows[0].slope))];
  const isInside = (by: number) => rows.every(way =>
    SAMPLES.every(along => at(...on({ ...way, x: way.x + dx * by, y: way.y + dy * by }, length * LETTERED, along)) >= KEPT * size));
  const reach = (side: number) => {
    let far = 0;
    while (far < FARTHEST && isInside(side * (far + 0.125) * size)) far += 0.125;
    return Math.round(far * size);
  };
  return [reach(1), reach(-1)];
}

/** Of Web Mercator's metres, the longitude and latitude, to some ten metres. */
function onTheGround([x, y]: Point): Point {
  const round = (degrees: number) => Math.round(degrees * 1e4) / 1e4;
  return [round((x / HALF_THE_WORLD) * 180), round((Math.atan(Math.sinh((y / HALF_THE_WORLD) * Math.PI)) * 180) / Math.PI)];
}

/**
 * The spots found, under the name and the outline they were found for: Europe's 48 take a third of a
 * second to find, and a region's outline changes only when a curator edits it.
 */
const found = new Map<string, NameSpot | null>();
const MOST_KEPT = 20_000;

/**
 * Where each region's name goes, of its largest land as a GeoJSON polygon in Web Mercator. Other
 * requests are let in between two regions, since a search holds the process.
 */
export async function nameSpots(regions: readonly { name: string; land: string | null }[]): Promise<(NameSpot | null)[]> {
  const spots: (NameSpot | null)[] = [];
  for (const { name, land } of regions) {
    if (land === null) { spots.push(null); continue; }
    const key = createHash('sha256').update(`${name}\n${land}`).digest('base64');
    let spot = found.get(key);
    if (spot === undefined) {
      await nextTurn();
      spot = spotIn(name, (JSON.parse(land) as { coordinates: Point[][] }).coordinates);
      if (found.size >= MOST_KEPT) found.clear();
      found.set(key, spot);
    }
    spots.push(spot);
  }
  return spots;
}
