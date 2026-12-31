/**
 * Coordinates of a World Heritage site's list counted from an old national
 * meridian instead of from Greenwich (#3894, ADR-0360). The shelters of
 * Aldeaquemada (874-105 to 874-129) are given at −0.25 to −0.32, their
 * distance east of Madrid's meridian written as if west of Greenwich, and so
 * stood in the sea off Alicante, 270 km from the village.
 *
 * A line is read again from the old meridian only where all of it holds:
 * - no leaf of the base layer holds its point;
 * - the nearest line before it in the list and the nearest after it that
 *   stand on land and over `FAR_M` away tell where it belongs: counted from
 *   the old meridian of the country one of them stands in, it falls within
 *   `NEAR_M` of one of them;
 * - one meridian and one sign alone answer so;
 * - `AT_LEAST` lines of the site answer with that meridian and that sign.
 *
 * Off land is what keeps the rule safe: without it a shelter of Cieza in
 * Murcia, right where it stands, is moved 50 km to a neighbour's side. The
 * country is the one a neighbour's ground lies in, never the one the list
 * names (ADR-0252 decision 2).
 */

import { distanceMeters } from '@tyr/shared/moves';
import { groundOfPoints, type PointGround } from '../../db/countriesOfPoints.js';
import type { ParsedLocation } from './types.js';

/** The national meridians of the EPSG register, in degrees from Greenwich, by the country whose maps counted from them. */
const OLD_MERIDIANS: Readonly<Record<string, { name: string; lon: number }>> = {
  BE: { name: 'Brussels', lon: 4.367975 },
  CH: { name: 'Bern', lon: 7.439583 },
  CO: { name: 'Bogotá', lon: -74.080917 },
  ES: { name: 'Madrid', lon: -3.687939 },
  FR: { name: 'Paris', lon: 2.337229 },
  GR: { name: 'Athens', lon: 23.716338 },
  ID: { name: 'Jakarta', lon: 106.807719 },
  IT: { name: 'Rome', lon: 12.452333 },
  NO: { name: 'Oslo', lon: 10.722917 },
  PT: { name: 'Lisbon', lon: -9.131906 },
  SE: { name: 'Stockholm', lon: 18.058278 },
};

/** Two longitudes this near are one: a tenth of a metre. */
const SAME_LON_DEG = 1e-6;

/**
 * Whether `lon` is a list's longitude read from Greenwich. A pin is not while the move to a new reading waits for a
 * curator, whatever the list gave before.
 */
export function standsOnReading(lon: number, given: { meridian: string; longitude: number }): boolean {
  const from = Object.values(OLD_MERIDIANS).find(({ name }) => name === given.meridian)?.lon ?? NaN;
  return [1, -1].some(sign => Math.abs(from + sign * given.longitude - lon) < SAME_LON_DEG);
}

/** A neighbour this near stands with the line itself and says nothing of where it belongs. */
const FAR_M = 40_000;
/** How near a neighbour the line has to fall, read again. From 15 to 30 km the same lines answer. */
const NEAR_M = 15_000;
/** One slip may be chance; a stretch of a list copied unconverted is not. */
const AT_LEAST = 3;

const apart = (a: { lon: number; lat: number }, b: { lon: number; lat: number }): number =>
  distanceMeters(a.lon, a.lat, b.lon, b.lat);

interface Reading { name: string; sign: 1 | -1; lon: number }

/** The one reading from an old meridian that puts the line by a neighbour; null where none or several do. */
function readingBeside(
  line: ParsedLocation, neighbours: ReadonlyArray<{ line: ParsedLocation; country: string | null }>,
): Reading | null {
  const meridians = new Set(neighbours.flatMap(({ country }) => OLD_MERIDIANS[country ?? ''] ?? []));
  const answers = [...meridians].flatMap(({ name, lon }) => ([1, -1] as const)
    .map(sign => ({ name, sign, lon: lon + sign * line.lon }))
    .filter(read => neighbours.some(({ line: near }) => apart({ lon: read.lon, lat: line.lat }, near) <= NEAR_M)));
  return answers.length === 1 ? answers[0] : null;
}

/** The site's lines, each counted from an old meridian read again from Greenwich, in their order. `grounds` is each line's, in the same order. */
export function readOldMeridians(lines: readonly ParsedLocation[], grounds: readonly PointGround[]): ParsedLocation[] {
  // The list's own numbering is its order: the source hands the lines over in none.
  const listed = lines.map((line, index) => ({ line, index, ...grounds[index] }))
    .sort((a, b) => a.line.externalRef.localeCompare(b.line.externalRef, 'en', { numeric: true }));
  const readings = new Map<number, Reading>();
  listed.forEach(({ line, index, onLand }, at) => {
    if (onLand) return;
    const tells = (one: typeof listed[number]) => one.onLand && apart(one.line, line) > FAR_M;
    const neighbours = [listed.slice(0, at).reverse().find(tells), listed.slice(at + 1).find(tells)].filter(one => one !== undefined);
    const reading = readingBeside(line, neighbours);
    if (reading) readings.set(index, reading);
  });
  // By reference: a line the list repeats is one line.
  const agreeing = (reading: Reading) => new Set([...readings]
    .filter(([, { name, sign }]) => name === reading.name && sign === reading.sign)
    .map(([index]) => lines[index].externalRef.toLowerCase())).size;
  return lines.map((line, index) => {
    const reading = readings.get(index);
    if (!reading || agreeing(reading) < AT_LEAST) return line;
    return { ...line, lon: reading.lon, oldMeridian: { meridian: reading.name, publishedLon: line.lon } };
  });
}

/** `readOldMeridians` over the ground the base layer holds. A site of fewer lines than the rule needs asks nothing. */
export async function fromGreenwich(lines: readonly ParsedLocation[]): Promise<ParsedLocation[]> {
  if (lines.length <= AT_LEAST) return [...lines];
  return readOldMeridians(lines, await groundOfPoints(lines));
}
