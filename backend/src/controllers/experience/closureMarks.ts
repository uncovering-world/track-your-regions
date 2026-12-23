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
 */

import { pool } from '../../db/index.js';
import type { ClosureMark, ConditionMark, SeasonMark } from '../../api/responses/experiences.js';
import { PLACE_CONDITIONS, PLACE_RUINED, type ClosureReason, type DateSpan, type PlaceCondition } from '@tyr/shared/lifetime';
import { yearDaysSql } from '../../db/readerPredicates.js';

/** A period (`p`, a `place_periods` row: a closure or a condition) in force today: begun, and not past its last day. */
export function periodInForceSql(p = 'p'): string {
  return `(${p}.from_first IS NULL OR ${p}.from_first <= current_day_index())
      AND (NOT ${p}.ended OR ${p}.until_last >= current_day_index())`;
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
   WHERE c.experience_id = ANY($1::int[]) AND c.says = 'closed' AND c.kind_id IS NULL AND ${onDate}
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

/** The seasons of these places, the first written first. */
export const SEASON_MARKS_SQL = `
  SELECT s.experience_id, s.from_month, s.until_month, s.shifts
    FROM place_seasons s
   WHERE s.experience_id = ANY($1::int[])
   ORDER BY s.experience_id, s.id`;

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
    of(row.experience_id).closure ??= {
      until: row.until_year === null ? null : { year: row.until_year, month: row.until_month, day: row.until_day },
      why: row.what,
    };
  }
  for (const row of seasons.rows) {
    of(row.experience_id).season ??= { from_month: row.from_month, until_month: row.until_month, shifts: row.shifts };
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
