/**
 * The marks of a closure, a season and a ruin on a list's row and on a card
 * (#2649, mock V3, ADR-0217 decisions 2 and 9, ADR-0267 decision 5). The
 * Pergamon Museum reads "Closed until 2027", greyed, in whichever kind's list
 * it sits; Verla Groundwood and Board Mill "Open from May to September"; St.
 * Nicholas in Hamburg "In ruins since 1943", not greyed, since a ruin is open
 * to visit. No mark hides a place or changes a count: the list, its count and
 * its section are read as they are, and the marks of the page's places are
 * read beside them in statements of their own, by the places' ids, over
 * `idx_place_periods_closures`, `idx_place_periods_ruins` and
 * `idx_place_seasons_of`, so the list's plan does not move.
 *
 * A closure and a ruin are the place's (`kind_id` null): the building is shut,
 * or stands in ruins, whatever kind it is offered in. Each shows while it is
 * in force today: it has begun, and it has no end or its last day is today or
 * later (`periodInForceSql`). One past its end stops showing on the day
 * after, with no run and no sweep.
 */

import { pool } from '../../db/index.js';
import type { ClosureMark, RuinMark, SeasonMark } from '../../api/responses/experiences.js';
import { PLACE_RUINED, type ClosureReason, type DateSpan } from '@tyr/shared/lifetime';

/** A period (`p`, a `place_periods` row: a closure or a ruin) in force today: begun, and not past its last day. */
export function periodInForceSql(p = 'p'): string {
  return `(${p}.from_first IS NULL OR ${p}.from_first <= current_day_index())
      AND (NOT ${p}.ended OR ${p}.until_last >= current_day_index())`;
}

/** The marks of one place. */
export interface PlaceMarks {
  closure: ClosureMark | null;
  season: SeasonMark | null;
  ruin: RuinMark | null;
}

/** The marks of a place that holds none. */
export const NO_MARKS: PlaceMarks = Object.freeze({ closure: null, season: null, ruin: null });

interface ClosureRow {
  experience_id: number;
  until_year: number | null;
  until_month: number | null;
  until_day: number | null;
  what: ClosureReason | null;
}

interface RuinRow {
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
 * The closures in force of these places, the one with no end first and then
 * the one that ends last, as a place closed for now reads "Closed for now"
 * whatever reopening is announced.
 */
export const CLOSURE_MARKS_SQL = `
  SELECT c.experience_id, c.until_year, c.until_month, c.until_day, c.what
    FROM place_periods c
   WHERE c.experience_id = ANY($1::int[]) AND c.says = 'closed' AND c.kind_id IS NULL AND ${periodInForceSql('c')}
   ORDER BY c.experience_id, c.ended, c.until_last DESC`;

/**
 * The ruins in force of these places. A place's ruins never overlap
 * (`conditionsFault`), so at most one is in force on a day.
 */
export const RUIN_MARKS_SQL = `
  SELECT r.experience_id, r.from_year, r.from_month, r.from_day, r.from_span, r.from_circa
    FROM place_periods r
   WHERE r.experience_id = ANY($1::int[]) AND r.says = '${PLACE_RUINED}' AND r.kind_id IS NULL AND ${periodInForceSql('r')}
   ORDER BY r.experience_id, r.ordinal`;

/** The seasons of these places, the first written first. */
export const SEASON_MARKS_SQL = `
  SELECT s.experience_id, s.from_month, s.until_month, s.shifts
    FROM place_seasons s
   WHERE s.experience_id = ANY($1::int[])
   ORDER BY s.experience_id, s.id`;

/**
 * The marks of each of these places that holds one, read in three small
 * statements by their ids; in two without the ruins, for a card.
 */
export async function marksOf(placeIds: readonly number[], withRuins = true): Promise<Map<number, PlaceMarks>> {
  const marks = new Map<number, PlaceMarks>();
  if (placeIds.length === 0) return marks;
  const ids = [...new Set(placeIds)];
  const [closures, seasons, ruins] = await Promise.all([
    pool.query<ClosureRow>(CLOSURE_MARKS_SQL, [ids]),
    pool.query<SeasonRow>(SEASON_MARKS_SQL, [ids]),
    withRuins ? pool.query<RuinRow>(RUIN_MARKS_SQL, [ids]) : { rows: [] as RuinRow[] },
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
  for (const row of ruins.rows) {
    of(row.experience_id).ruin ??= {
      since: row.from_year === null ? null : {
        year: row.from_year, month: row.from_month, day: row.from_day, span: row.from_span, circa: row.from_circa,
      },
    };
  }
  return marks;
}

/** The marks of one place, null where it holds none: what its card reads. */
export async function marksOfPlace(placeId: number): Promise<PlaceMarks> {
  // The card says a ruin in its dates line (`time.ruined`), so it reads none here.
  return (await marksOf([placeId], false)).get(placeId) ?? NO_MARKS;
}

/** Each row with the marks of its place `marksOf` read, keyed only where it carries one. */
export function withMarks<Row extends { id: number }>(rows: readonly Row[], marks: ReadonlyMap<number, PlaceMarks>): Array<Row & {
  closure?: ClosureMark; season?: SeasonMark; ruin?: RuinMark;
}> {
  return rows.map((row) => {
    const held = marks.get(row.id);
    if (!held) return row;
    return {
      ...row,
      ...(held.closure ? { closure: held.closure } : {}),
      ...(held.season ? { season: held.season } : {}),
      ...(held.ruin ? { ruin: held.ruin } : {}),
    };
  });
}
