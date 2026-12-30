import type { MarkerData } from './buildMarkers';

/** A longer list than this is a crowd over a country, where only the best known of each neighbourhood stand out. */
const CROWD = 100;

/** The whole zooms a dot may become a full one at: from the whole world to the streets. */
const FIRST_ZOOM = 2;
const LAST_ZOOM = 18;
/** A dot no zoom gives room: it stands within a few steps of a better known one. */
export const NEVER_LEADS = 99;

/** How far apart two full dots stand on the screen, in pixels: a dot and its edge, with a little air. */
const APART = 17;
/** Over a country a crowd's leading places stand farther apart, or they would hide the land. */
const APART_OVER_A_COUNTRY = 28;
const COUNTRY_TO = 8;
const TOWN_FROM = 11;

function apartAt(zoom: number, isCrowd: boolean): number {
  if (!isCrowd || zoom >= TOWN_FROM) return APART;
  const nearer = Math.max(0, zoom - COUNTRY_TO) / (TOWN_FROM - COUNTRY_TO);
  return APART_OVER_A_COUNTRY + (APART - APART_OVER_A_COUNTRY) * nearer;
}

/** Where a pin stands on the flat map of the whole world, whose side is 1. */
function onTheMap({ longitude, latitude }: MarkerData) {
  const north = Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI;
  return { x: (((longitude + 180) / 360) % 1 + 1) % 1, y: (1 - north) / 2 };
}
type Spot = ReturnType<typeof onTheMap>;

/** The short way round, so Fiji's islands stay side by side across the antimeridian. */
function distance(a: Spot, b: Spot): number {
  const across = Math.abs(a.x - b.x);
  return Math.hypot(Math.min(across, 1 - across), a.y - b.y);
}

/** Spots kept in squares as wide as the distance asked about, so only the neighbouring squares are looked at. */
function heldApart(apart: number) {
  const across = Math.max(1, Math.floor(1 / apart));
  const squares = new Map<number, Spot[]>();
  const square = (spot: Spot, right = 0, down = 0) =>
    (Math.floor(spot.y * across) + down) * across + ((Math.floor(spot.x * across) + right + across) % across);
  return {
    hold: (spot: Spot) => {
      const at = square(spot);
      squares.set(at, [...(squares.get(at) ?? []), spot]);
    },
    hasRoom: (spot: Spot) => [-1, 0, 1].every(down => [-1, 0, 1].every(right =>
      (squares.get(square(spot, right, down)) ?? []).every(held => distance(held, spot) >= apart))),
  };
}

/**
 * The zoom from which each pin is a full dot rather than a small one. At every zoom the best known
 * take their room first, in the list's order, and a pin that has it keeps it closer by. So Italy opens
 * on Rome, Milan and Pompeii, Sardinia still has its own, and in a town's centre no full dot lies on another.
 */
export function leadingPins(pins: readonly MarkerData[], bestFirst: readonly { id: number }[]): ReadonlyMap<string, number> {
  const rank = new Map(bestFirst.map((place, index) => [place.id, index]));
  const rankOf = (pin: MarkerData) => Math.min(...pin.experienceIds.map(id => rank.get(id) ?? bestFirst.length));
  let waiting = pins.map(pin => ({ id: pin.id, spot: onTheMap(pin), rank: rankOf(pin) })).sort((a, b) => a.rank - b.rank);

  const leadsFrom = new Map(pins.map(pin => [pin.id, NEVER_LEADS]));
  const leading: Spot[] = [];
  for (let zoom = FIRST_ZOOM; zoom <= LAST_ZOOM && waiting.length > 0; zoom++) {
    const held = heldApart(apartAt(zoom, pins.length > CROWD) / (512 * 2 ** zoom));
    leading.forEach(held.hold);
    waiting = waiting.filter(({ id, spot }) => {
      if (!held.hasRoom(spot)) return true;
      held.hold(spot);
      leading.push(spot);
      leadsFrom.set(id, zoom);
      return false;
    });
  }
  return leadsFrom;
}

/** Whether the pins are so many that from afar the heat stands for the small ones. */
export const isCrowd = (pins: readonly MarkerData[]) => pins.length > CROWD;
