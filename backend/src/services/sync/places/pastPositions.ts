/**
 * A place's past positions as its Wikidata item states them (#2893,
 * ADR-0217 decision 11, ADR-0225 decision 19): a coordinate (`P625`) dated
 * with an end time (`P582`), beside a coordinate that still holds. The Arch of
 * Neutrality's item states central Ashgabat from 12 December 1998 until 2010
 * and, preferred, its site 7 km south from 2010; the Temple of Taffeh's states
 * Nubia until 1971 and Leiden from 1971.
 *
 * A dated coordinate is a past position only where the item also states where
 * the place stands now, more than `LOCATION_UNCHANGED_METERS` from it. Nelson's
 * Pillar states only the spot where it stood until 1966, which is where it
 * stood, not a site it left; the Temple of Ellesyia, in Turin since 1965,
 * states only its Nubian site, and the catalogue cannot tell a move from it.
 * An end time with no date, or a start or an end at a date no period can
 * hold (30 February), reports nothing of that coordinate: a start stated
 * wrong is not a start not known. Nor does a point no past position may hold (`isSite`: off
 * the planet, or Null Island), on either side: a current coordinate at Null Island
 * is no sign of where the place stands now. A list the rule both sides apply refuses
 * (`positionsFault`, two positions that overlap) is not reported at all.
 *
 * The positions are the record's view, which the run asks a curator about
 * (`lifetimeWrites.ts`); no run writes one onto the place.
 */

import { distanceMeters, LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import { SOURCE_ID_SHAPES } from '@tyr/shared/identifiers';
import {
  FURTHEST_YEARS_AHEAD, latestDayOnEarth, positionOrder, positionsFault, type CalendarDay,
} from '@tyr/shared/lifetime';
import { isSite, type SourcedDate, type SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import type { QualifierTime, StatedCoordinate } from '../subset/standing.js';
import { dateOfStatement } from '../statedDate.js';

/** A statement's id in the shape the tables hold (`Q2564552$…`), or null for one in any other. */
function statementId(id: string): string | null {
  const upper = id.replace(/^q/, 'Q');
  return SOURCE_ID_SHAPES['wikidata-statement'].test(upper) ? upper : null;
}

/** A qualifier's time as one end of a period, read from `property` of `statement`, or null where no date can hold it. */
function endOf(stated: QualifierTime | null, property: 'P580' | 'P582', statement: string, latestYear: number): SourcedDate | null {
  if (!stated) return null;
  const date = dateOfStatement({ time: stated.time, julian: stated.julian, circa: false }, latestYear);
  return date ? { ...date, property, statement: statementId(statement) } : null;
}

/** The item's past positions, in time order, or none. */
export function pastPositionsOf(
  coordinates: readonly StatedCoordinate[], today: CalendarDay = latestDayOnEarth(new Date()),
): SourcedPeriod[] {
  // Only a point a place may stand at says where it stands now: Null Island is no evidence of a move.
  const here = coordinates.filter((coordinate) => !coordinate.ended && isSite(coordinate));
  if (here.length === 0) return [];
  const latestYear = today.year + FURTHEST_YEARS_AHEAD;
  const positions = coordinates
    .filter((coordinate) => coordinate.ended && isSite(coordinate)
      && here.every((now) => distanceMeters(coordinate.lon, coordinate.lat, now.lon, now.lat) > LOCATION_UNCHANGED_METERS))
    .flatMap((coordinate): SourcedPeriod[] => {
      const until = endOf(coordinate.until, 'P582', coordinate.statement, latestYear);
      if (!until) return [];
      const from = endOf(coordinate.from, 'P580', coordinate.statement, latestYear);
      // A start stated as a date no period can hold, 30 February, is not a start not known.
      if (coordinate.from && !from) return [];
      return [{ from, ended: true, until, ending: null, what: null, at: { lat: coordinate.lat, lon: coordinate.lon } }];
    })
    .sort(positionOrder);
  // The rule the writer asks, less the place's standing, which a curator's answer is held to.
  return positionsFault(positions, [], today) ? [] : positions;
}
