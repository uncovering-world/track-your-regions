/**
 * How far and which way one site lies from another, in a traveller's words
 * (#3044): the Arch of Neutrality's old site is "7 km north" of where it
 * stands today. The distance and the direction are the move's (`movedBy` in
 * `moveDescription.ts`, the server's distance and one of eight compass
 * points); only the rounding is the card's. A distance that rounds to under 1 km is in
 * metres, to the nearest 100 m and at least 100 m; from 950 m it reads "1 km",
 * never "1,000 m".
 */

import { movedBy } from './moveDescription';

type LngLat = readonly [number, number];

/** "7 km north", "400 m west": where `to` lies seen from `from`, its number in the reader's locale. */
export function offsetWords([fromLon, fromLat]: LngLat, [toLon, toLat]: LngLat, locale?: string): string {
  const move = movedBy({ lon: fromLon, lat: fromLat }, { lon: toLon, lat: toLat })!;
  const distance = move.meters < 950
    ? `${Math.max(100, Math.round(move.meters / 100) * 100).toLocaleString(locale)} m`
    : `${Math.round(move.meters / 1000).toLocaleString(locale)} km`;
  return `${distance} ${move.heading}`;
}
