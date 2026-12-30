import type { MarkerData } from './buildMarkers';
import { distance, onTheMap, pixelsAt, squaresOf } from './worldSquares';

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

/**
 * The zoom from which each pin is a full dot rather than a small one. At every zoom the best known
 * take their room first, in the list's order, and a pin that has it keeps it closer by. So Italy opens
 * on Rome, Milan and Pompeii, Sardinia still has its own, and in a town's centre no full dot lies on another.
 * A pin its town's circle stands for (`inside`, `townMarks`) takes no room there, only what it needs once the circle lets it go.
 */
export function leadingPins(
  pins: readonly MarkerData[], bestFirst: readonly { id: number }[], inside?: ReadonlyMap<string, readonly number[]>,
): ReadonlyMap<string, number> {
  const rank = new Map(bestFirst.map((place, index) => [place.id, index]));
  const rankOf = (pin: MarkerData) => Math.min(...pin.experienceIds.map(id => rank.get(id) ?? bestFirst.length));
  let waiting = pins.map(pin => ({ id: pin.id, spot: onTheMap(pin.longitude, pin.latitude), inside: inside?.get(pin.id), rank: rankOf(pin) })).sort((a, b) => a.rank - b.rank);

  const leadsFrom = new Map(pins.map(pin => [pin.id, NEVER_LEADS]));
  type Pin = (typeof waiting)[number];
  const leading: Pin[] = [];
  for (let zoom = FIRST_ZOOM; zoom <= LAST_ZOOM && waiting.length > 0; zoom++) {
    const apartFrom = (at: number) => pixelsAt(at, apartAt(at, pins.length > CROWD));
    const apart = apartFrom(zoom);
    const held = squaresOf<Pin>(apart);
    const needs = (pin: Pin) => {
      let shown = zoom;
      while (pin.inside?.includes(shown)) shown += 1;
      return apartFrom(shown);
    };
    leading.forEach(held.put);
    waiting = waiting.filter((pin) => {
      if (pin.inside?.includes(zoom) || held.within(pin.spot, apart).some(other => distance(other.spot, pin.spot) < needs(other))) return true;
      held.put(pin);
      leading.push(pin);
      leadsFrom.set(pin.id, zoom);
      return false;
    });
  }
  return leadsFrom;
}

/** Whether the pins are so many that from afar the heat stands for the small ones. */
export const isCrowd = (pins: readonly MarkerData[]) => pins.length > CROWD;
