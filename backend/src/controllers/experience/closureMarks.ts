/**
 * The marks of a closure, a season and a condition on a list's row and on a
 * card (#2649, mock V3, ADR-0217 decisions 2 and 9, ADR-0267 decision 5,
 * ADR-0274 decision 5). The Pergamon Museum reads "Closed until 2027", greyed,
 * in whichever kind's list it sits; Verla Groundwood and Board Mill "Open from
 * May to September"; St. Nicholas in Hamburg "In ruins since 1943" and the Old
 * Synagogue in Kraków "Not in worship since 1958", neither greyed, since a ruin
 * and a place not in worship are open to visit. No mark hides a place or
 * changes a count: the list, its count and its section are read as they are,
 * and the marks of the page's places are read beside them in statements of
 * their own, by the places' ids, over `idx_place_periods_closures`,
 * `idx_place_periods_ruins`, `idx_place_periods_secular` and
 * `idx_place_seasons_of`, so the list's plan does not move.
 *
 * A closure and a condition are the place's (`kind_id` null): the building is
 * shut, stands in ruins or holds no services, whatever kind it is offered in.
 * A closure shows while it is in force today: it has begun, and it has no end
 * or its last day is today or later (`periodInForceSql`). One past its end
 * stops showing on the day after, with no run and no sweep. A list read as of a
 * past year reads both on that year's days. A closure shows where the place was
 * surely closed on every day of the year, as a dated trip is held to it
 * (`venue_closed_on()`): the Pergamon Museum, closed from 23 October 2023 until
 * 2027, shows it as of 2025 and not as of 2023, when it was open until October,
 * and one whose start is not known shows in no past year (#3310). A condition
 * shows where it meets a day of the year: Hagia Sophia as of 1950 reads "Not in
 * worship since 1935" and today none.
 *
 * A closure or a season of a named part of the place (#3378, ADR-0321) is no
 * mark: the Pyramid of Menkaure is open while its inside is closed. Only the
 * place's own card reads them, a line each (`partTimesOfPlace`), and the marks
 * leave them out by the one question of `db/readerPredicates.ts`.
 */

import { pool } from '../../db/index.js';
import type { ConditionMark } from '../../api/responses/experiences.js';
import type { ClosureMark, PartClosure, PartSeason, SeasonMark } from '../../api/responses/openingMarks.js';
import {
  latestDayOnEarth, periodOf, PLACE_CONDITIONS, PLACE_RUINED, type ClosureReason, type DateSpan, type PlaceCondition, type PlaceDate,
} from '@tyr/shared/lifetime';
import { placeClosedSql, wholePlaceSql, yearDaysSql } from '../../db/readerPredicates.js';

/** A period (`p`, a `place_periods` row: a closure or a condition) in force today: begun, and not past its last day. */
export function periodInForceSql(p = 'p'): string {
  return `(${p}.from_first IS NULL OR ${p}.from_first <= current_day_index())
      AND (NOT ${p}.ended OR ${p}.until_last >= current_day_index())`;
}

/** Whether an end a curator gives lies wholly before today: a closure that holds no more, and marks nothing. */
export function endHasPassed(until: PlaceDate): boolean {
  return periodOf(until).last < periodOf({ ...latestDayOnEarth(new Date()), span: null, circa: false }).first;
}

/** The marks of one place. */
export interface PlaceMarks {
  closure: ClosureMark | null;
  season: SeasonMark | null;
  ruin: ConditionMark | null;
  secular: ConditionMark | null;
}

/** The marks of a place that holds none. */
export const NO_MARKS: PlaceMarks = Object.freeze({ closure: null, season: null, ruin: null, secular: null });

/** The field of `PlaceMarks` each condition's mark is carried in. */
const MARK_OF: Record<PlaceCondition, 'ruin' | 'secular'> = { [PLACE_RUINED]: 'ruin', secular: 'secular' };

/** What a place's card says of its named parts (#3378): the closures in force today and the seasons, by the part's name. */
export interface PartTimes {
  closures: PartClosure[];
  seasons: PartSeason[];
}

/** A place none of whose parts is closed or seasonal. */
export const NO_PART_TIMES: PartTimes = Object.freeze({ closures: [], seasons: [] });

interface ClosureRow {
  experience_id: number;
  until_year: number | null;
  until_month: number | null;
  until_day: number | null;
  what: ClosureReason | null;
}

interface ConditionRow {
  says: PlaceCondition;
  experience_id: number;
  from_year: number | null;
  from_month: number | null;
  from_day: number | null;
  from_span: DateSpan | null;
  from_circa: boolean;
}

interface SeasonRow {
  experience_id: number;
  from_month: number;
  until_month: number;
  shifts: boolean;
}

/**
 * The closures of these places on the list's date: in force today, or surely
 * all through the year bound as `$2`. The one with no end is first and then the
 * one that ends last, as a place closed for now reads "Closed for now" whatever
 * reopening is announced.
 */
export function closureMarksSql(asOfYear: boolean): string {
  const days = yearDaysSql('$2');
  const onDate = asOfYear
    ? `c.from_year IS NOT NULL AND date_last(c.from_year, c.from_month, c.from_day, c.from_span) <= ${days.first}
      AND (NOT c.ended OR date_first(c.until_year, c.until_month, c.until_day, c.until_span) >= ${days.last})`
    : periodInForceSql('c');
  return `
  SELECT c.experience_id, c.until_year, c.until_month, c.until_day, c.what
    FROM place_periods c
   WHERE c.experience_id = ANY($1::int[]) AND ${placeClosedSql('c')} AND c.kind_id IS NULL AND ${onDate}
   ORDER BY c.experience_id, c.ended, c.until_last DESC`;
}

/**
 * The conditions of these places on the list's date, one branch per condition
 * so each reads its own partial index: in force today, or meeting a day of the
 * year bound as `$2` by its outer days. A place's periods of one condition
 * never overlap (`conditionsFault`), so at most one is in force on a day; a
 * year may meet two, and the one begun last is first, as the dates line marks
 * the latest begun.
 */
export function conditionMarksSql(asOfYear: boolean): string {
  const days = yearDaysSql('$2');
  const onDate = asOfYear ? `period_meets(c.from_first, c.ended, c.until_last, ${days.first}, ${days.last})` : periodInForceSql('c');
  return PLACE_CONDITIONS.map((says) => `
  SELECT c.says, c.experience_id, c.ordinal, c.from_year, c.from_month, c.from_day, c.from_span, c.from_circa
    FROM place_periods c
   WHERE c.experience_id = ANY($1::int[]) AND c.says = '${says}' AND c.kind_id IS NULL AND ${onDate}`)
    .join('\n  UNION ALL') + '\n   ORDER BY experience_id, says, ordinal DESC';
}

/** The seasons of these places as a whole, the first written first. */
export const SEASON_MARKS_SQL = `
  SELECT s.experience_id, s.from_month, s.until_month, s.shifts
    FROM place_seasons s
   WHERE s.experience_id = ANY($1::int[]) AND ${wholePlaceSql('s')}
   ORDER BY s.experience_id, s.id`;

/** The closures in force today of the place's named parts, one a part, chosen as the place's own is (`closureMarksSql`). */
const PART_CLOSURES_SQL = `
  SELECT DISTINCT ON (lower(c.part)) c.experience_id, c.part, c.until_year, c.until_month, c.until_day, c.what
    FROM place_periods c
   WHERE c.experience_id = $1 AND c.says = 'closed' AND NOT ${wholePlaceSql('c')} AND ${periodInForceSql('c')}
   ORDER BY lower(c.part), c.ended, c.until_last DESC`;

/** The seasons of the place's named parts. */
const PART_SEASONS_SQL = `
  SELECT s.experience_id, s.part, s.from_month, s.until_month, s.shifts
    FROM place_seasons s
   WHERE s.experience_id = $1 AND NOT ${wholePlaceSql('s')}
   ORDER BY lower(s.part), s.id`;

const closureMark = (row: ClosureRow): ClosureMark => ({
  until: row.until_year === null ? null : { year: row.until_year, month: row.until_month, day: row.until_day },
  why: row.what,
});

const seasonMark = (row: SeasonRow): SeasonMark => ({ from_month: row.from_month, until_month: row.until_month, shifts: row.shifts });

/**
 * The marks of each of these places that holds one, read in three small
 * statements by their ids; in two without the conditions, for a card. The
 * closures and the conditions are read on `year`'s days where the list is read
 * as of it, and on today otherwise. A season is of every year.
 */
export async function marksOf(
  placeIds: readonly number[], { year, withConditions = true }: { year?: number; withConditions?: boolean } = {},
): Promise<Map<number, PlaceMarks>> {
  const marks = new Map<number, PlaceMarks>();
  if (placeIds.length === 0) return marks;
  const ids = [...new Set(placeIds)];
  const onDate = year === undefined ? [ids] : [ids, year];
  const [closures, seasons, conditions] = await Promise.all([
    pool.query<ClosureRow>(closureMarksSql(year !== undefined), onDate),
    pool.query<SeasonRow>(SEASON_MARKS_SQL, [ids]),
    withConditions
      ? pool.query<ConditionRow>(conditionMarksSql(year !== undefined), onDate)
      : { rows: [] as ConditionRow[] },
  ]);
  const of = (id: number): PlaceMarks => {
    const held = marks.get(id) ?? { ...NO_MARKS };
    marks.set(id, held);
    return held;
  };
  for (const row of closures.rows) {
    of(row.experience_id).closure ??= closureMark(row);
  }
  for (const row of seasons.rows) {
    of(row.experience_id).season ??= seasonMark(row);
  }
  for (const row of conditions.rows) {
    of(row.experience_id)[MARK_OF[row.says]] ??= {
      since: row.from_year === null ? null : {
        year: row.from_year, month: row.from_month, day: row.from_day, span: row.from_span, circa: row.from_circa,
      },
    };
  }
  return marks;
}

/** The marks of one place, null where it holds none: what its card reads. */
export async function marksOfPlace(placeId: number): Promise<PlaceMarks> {
  // The card says a ruin and a span not in worship in its dates line
  // (`time.ruined`, `time.secular`), so it reads neither here.
  return (await marksOf([placeId], { withConditions: false })).get(placeId) ?? NO_MARKS;
}

/**
 * What the place's card says of its named parts (#3378): "Closed: the inside of
 * the pyramid", "Open from April to October: the palace". A closure is read on
 * today alone, as a card read as of a past year says none.
 */
export async function partTimesOfPlace(placeId: number): Promise<PartTimes> {
  const [closures, seasons] = await Promise.all([
    pool.query<ClosureRow & { part: string }>(PART_CLOSURES_SQL, [placeId]),
    pool.query<SeasonRow & { part: string }>(PART_SEASONS_SQL, [placeId]),
  ]);
  return {
    closures: closures.rows.map((row) => ({ part: row.part, ...closureMark(row) })),
    seasons: seasons.rows.map((row) => ({ part: row.part, ...seasonMark(row) })),
  };
}

/** Each row with the marks of its place `marksOf` read, keyed only where it carries one. */
export function withMarks<Row extends { id: number }>(rows: readonly Row[], marks: ReadonlyMap<number, PlaceMarks>): Array<Row & {
  closure?: ClosureMark; season?: SeasonMark; ruin?: ConditionMark; secular?: ConditionMark;
}> {
  return rows.map((row) => {
    const held = marks.get(row.id);
    if (!held) return row;
    return {
      ...row,
      ...(held.closure ? { closure: held.closure } : {}),
      ...(held.season ? { season: held.season } : {}),
      ...(held.ruin ? { ruin: held.ruin } : {}),
      ...(held.secular ? { secular: held.secular } : {}),
    };
  });
}
