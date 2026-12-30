/**
 * The towns that stand for their places over a country (ADR-0353): which place is in which town's circle at
 * each zoom. A circle takes in the places near its town, fewer the closer the map comes, so the dots leave it
 * one after another and by a town's own zoom each stands for itself.
 */

import type { MarkerData } from './buildMarkers';
import { TOWNS_FROM, TOWNS_TO } from './circledTowns';
import { distance, onTheMap, pixelsAt, type Spot, squaresOf } from './worldSquares';

/** A town as the names' tiles tell it (`martin/names/names.py`): `order` is less the greater it is. */
export interface Town { name: string; at: readonly [longitude: number, latitude: number]; order: number }

/** Fewer places than this are dots: one place says more by itself than its town does. */
const FEWEST = 2;

/** How many places a circle of each size holds at least, and how wide it is, in pixels. */
export const CIRCLES = [{ from: 1, wide: 8 }, { from: 6, wide: 11 }, { from: 18, wide: 15 }, { from: 50, wide: 21 }] as const;
export const wideOf = (places: number) => CIRCLES.reduce((wide, circle) => (places >= circle.from ? circle.wide : wide), 0);

const EQUATOR = 40_075;
/** How far from its town a place is still of it, in kilometres; on the screen never so far that the circle looks away from it, nor so near that a dot lies on it. */
const OF_THE_TOWN = 15;
const AT_MOST = 30;
const AT_LEAST = 16;
/** The least room between two circles, in pixels. */
const BETWEEN = 1;
/** How far a town with no room for its circle keeps lesser ones from taking its places, in pixels: Potsdam's are not of Werder. */
const SHADE = 10;
/** How far past a circle's edge a town's ring is still lost under it, in pixels. */
const RING = 2;
const reachOf = ({ at }: Town, zoom: number) => Math.max(pixelsAt(zoom, AT_LEAST),
  Math.min(pixelsAt(zoom, AT_MOST), OF_THE_TOWN / (EQUATOR * Math.cos((at[1] * Math.PI) / 180))));

/** A town of a million weighs twice what one of sixty thousand does: `order` falls by 200 for each ten times the people. */
const weightOf = ({ order }: Town) => 10 ** (-order / 800);

export interface TownMark extends Town {
  /** The whole zoom the circle is drawn at. */
  zoom: number;
  /** The places in it, each once, and how many of them the traveller has been to. */
  places: number;
  been: number;
  /** The other towns whose own ring lies under the circle: Quezon City's under Manila's. */
  covers: string[];
}

/** `inside` is the whole zooms at which a pin is in its town's circle; absent where it always stands for itself. */
export interface TownMarks { marks: TownMark[]; inside: ReadonlyMap<string, readonly number[]> }

interface Stand { town: Town; spot: Spot; weight: number; places: Set<number> }

/** Of the towns at hand the nearest to a spot. */
const nearestOf = (stands: readonly Stand[], spot: Spot) => stands.reduce<Stand | null>((best, stand) =>
  (best && distance(best.spot, spot) <= distance(stand.spot, spot) ? best : stand), null);

/**
 * The towns with a circle at a zoom: the ones with the most places nearest to them, and rather the greater, each
 * clear of the ones before it. So Rome has it before Vatican City, and Cologne before Bonn.
 */
function circledAt(zoom: number, stands: readonly Stand[], placed: readonly { pin: MarkerData; spot: Spot }[]) {
  const farthest = pixelsAt(zoom, AT_MOST);
  const byTown = squaresOf<Stand>(farthest);
  stands.forEach((stand) => { stand.places = new Set(); byTown.put(stand); });
  for (const { pin, spot } of placed) nearestOf(byTown.within(spot, farthest), spot)?.places.add(pin.experienceId);
  const drawn = squaresOf<Stand>(farthest);
  const left = squaresOf<Stand>(pixelsAt(zoom, SHADE));
  const circled = stands.filter(({ places }) => places.size > 0)
    .sort((a, b) => b.places.size * b.weight - a.places.size * a.weight)
    .filter((stand) => {
      const isClear = drawn.within(stand.spot, farthest).every(({ spot, places }) =>
        distance(spot, stand.spot) >= pixelsAt(zoom, Math.max(AT_LEAST, (wideOf(places.size) + wideOf(stand.places.size)) / 2 + BETWEEN)));
      const isDrawn = isClear && left.within(stand.spot, pixelsAt(zoom, SHADE)).length === 0;
      (isDrawn ? drawn : left).put(stand);
      return isDrawn;
    });
  return { circled, near: byTown };
}

export function townMarks(pins: readonly MarkerData[], towns: readonly Town[], isBeen: (placeId: number) => boolean): TownMarks {
  const placed = pins.map(pin => ({ pin, spot: onTheMap(pin.longitude, pin.latitude) }));
  const stands: Stand[] = towns.map(town => ({ town, spot: onTheMap(...town.at), weight: weightOf(town), places: new Set() }));
  const inside = new Map<string, number[]>();
  const marks: TownMark[] = [];
  for (let zoom = TOWNS_FROM; zoom < TOWNS_TO; zoom++) {
    const farthest = pixelsAt(zoom, AT_MOST);
    const byTown = squaresOf<Stand>(farthest);
    const { circled, near } = circledAt(zoom, stands, placed);
    const own = new Map<Stand, MarkerData[]>(circled.map(stand => [stand, []]));
    [...own.keys()].forEach(byTown.put);
    for (const { pin, spot } of placed) {
      const stand = nearestOf(byTown.within(spot, farthest), spot);
      if (stand && distance(stand.spot, spot) <= reachOf(stand.town, zoom)) own.get(stand)?.push(pin);
    }
    for (const [{ town, spot }, its] of own) {
      const places = new Set(its.map(pin => pin.experienceId));
      if (places.size < FEWEST) continue;
      its.forEach(({ id }) => inside.set(id, [...(inside.get(id) ?? []), zoom]));
      const been = new Set(its.filter(pin => isBeen(pin.locationId ?? pin.experienceId)).map(pin => pin.experienceId));
      const covers = near.within(spot, pixelsAt(zoom, wideOf(places.size) / 2 + RING)).map(({ town: { name } }) => name).filter(name => name !== town.name);
      marks.push({ ...town, zoom, places: places.size, been: been.size, covers });
    }
  }
  return { marks, inside };
}
