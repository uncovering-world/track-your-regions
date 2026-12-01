import type { SparqlBinding } from './wikidataUtils.js';
import { statedTime, type StatedTime } from './subset/standing.js';

/**
 * A year the Wikidata Query Service gives, in the item's own numbering (#2564,
 * ADR-0214).
 *
 * Wikidata's JSON, and so the subset, numbers a year before the common era
 * with no year zero: the Lion Capital of Ashoka's inception is `-0250`, 250
 * BC. The query service writes a date it knows to the year or finer as an
 * `xsd:dateTime`, which numbers years astronomically, so the same inception
 * comes back as `-0249` and `YEAR()` as -249; a decade, a century or anything
 * coarser it leaves as the item states it. Every live reader that stores or
 * compares a year turns it back with this one function, so a year read live
 * and the same year read from the subset (`yearOf`, `subset/values.ts`) are
 * one number.
 */

/** Wikidata's precision of a date given to the year: 9. A finer date (10 a month, 11 a day) is shifted too. */
const YEAR_PRECISION = 9;

/**
 * The item's own year for a year the query service gave at `precision`
 * (Wikidata's scale; a year's where the service bound none): 1 BC for the
 * service's 0, 250 BC for its -249, and an AD year or a coarser BC one as it
 * came.
 */
export function itemYearOf(serviceYear: number, precision: number | null | undefined): number {
  const precise = (precision ?? YEAR_PRECISION) >= YEAR_PRECISION;
  return precise && serviceYear <= 0 ? serviceYear - 1 : serviceYear;
}

/**
 * A time the live service bound, with the precision bound beside it, or null
 * where none was bound, its year in the item's own numbering (`itemYearOf`):
 * the Lion Capital of Ashoka's `-0249-01-01T00:00:00Z` at year precision is
 * 250 BC, as the subset reads it. The service writes a Julian date to the day
 * as the Gregorian day it is, so a time read here is never Julian.
 */
export function liveTimeOf(value: SparqlBinding[string] | undefined, precision: SparqlBinding[string] | undefined): StatedTime | null {
  if (!value?.value) return null;
  const time = statedTime(value.value, precision?.value === undefined ? undefined : Number(precision.value));
  return time && { ...time, year: itemYearOf(time.year, time.precision) };
}
