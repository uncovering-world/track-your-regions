/**
 * The marks of a closure and a season on a list's row and on a card (#2649,
 * mock V3, ADR-0217 decisions 2 and 9). The Pergamon Museum reads "Closed
 * until 2027", greyed, in whichever kind's list it sits; Verla Groundwood and
 * Board Mill "Open from May to September". A closure never hides a place and
 * never changes a count: the list, its count and its section are read as they
 * are, and the marks of the page's places are read beside them in statements
 * of their own, by the places' ids, over `idx_place_periods_closures` and
 * `idx_place_seasons_of`, so the list's plan does not move.
 *
 * A closure is the place's (`kind_id` null): the building is shut, whatever
 * kind it is offered in. It shows while it is in force today: it has begun,
 * and it has no end or its last day is today or later (`closureInForceSql`).
 * One past its end stops showing on the day after, with no run and no sweep.
 */

import { pool } from '../../db/index.js';
import type { ClosureMark, SeasonMark } from '../../api/responses/experiences.js';
import type { ClosureReason } from '@tyr/shared/lifetime';

/** A closure (`p`, a `place_periods` row saying `closed`) in force today: begun, and not past its last day. */
export function closureInForceSql(p = 'p'): string {
  return `(${p}.from_first IS NULL OR ${p}.from_first <= current_day_index())
      AND (NOT ${p}.ended OR ${p}.until_last >= current_day_index())`;
}

/** The marks of one place. */
export interface PlaceMarks {
  closure: ClosureMark | null;
  season: SeasonMark | null;
}

interface ClosureRow {
  experience_id: number;
  until_year: number | null;
  until_month: number | null;
  until_day: number | null;
  what: ClosureReason | null;
}

interface SeasonRow {
  experience_id: number;
  from_month: number;
  until_month: number;
  shifts: boolean;
}

/**
 * The closures in force of these places, the one with no end first and then
 * the one that ends last, as a place closed for now reads "Closed for now"
 * whatever reopening is announced.
 */
export const CLOSURE_MARKS_SQL = `
  SELECT c.experience_id, c.until_year, c.until_month, c.until_day, c.what
    FROM place_periods c
   WHERE c.experience_id = ANY($1::int[]) AND c.says = 'closed' AND c.kind_id IS NULL AND ${closureInForceSql('c')}
   ORDER BY c.experience_id, c.ended, c.until_last DESC`;

/** The seasons of these places, the first written first. */
export const SEASON_MARKS_SQL = `
  SELECT s.experience_id, s.from_month, s.until_month, s.shifts
    FROM place_seasons s
   WHERE s.experience_id = ANY($1::int[])
   ORDER BY s.experience_id, s.id`;

/** The marks of each of these places that holds one, read in two small statements by their ids. */
export async function marksOf(placeIds: readonly number[]): Promise<Map<number, PlaceMarks>> {
  const marks = new Map<number, PlaceMarks>();
  if (placeIds.length === 0) return marks;
  const ids = [...new Set(placeIds)];
  const [closures, seasons] = await Promise.all([
    pool.query<ClosureRow>(CLOSURE_MARKS_SQL, [ids]),
    pool.query<SeasonRow>(SEASON_MARKS_SQL, [ids]),
  ]);
  const of = (id: number): PlaceMarks => {
    const held = marks.get(id) ?? { closure: null, season: null };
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
  return marks;
}

/** The marks of one place, null where it holds none: what its card reads. */
export async function marksOfPlace(placeId: number): Promise<PlaceMarks> {
  return (await marksOf([placeId])).get(placeId) ?? { closure: null, season: null };
}

/** Each row with the marks of its place `marksOf` read, keyed only where it carries one. */
export function withMarks<Row extends { id: number }>(rows: readonly Row[], marks: ReadonlyMap<number, PlaceMarks>): Array<Row & {
  closure?: ClosureMark; season?: SeasonMark;
}> {
  return rows.map((row) => {
    const held = marks.get(row.id);
    if (!held) return row;
    return { ...row, ...(held.closure ? { closure: held.closure } : {}), ...(held.season ? { season: held.season } : {}) };
  });
}
