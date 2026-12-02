/**
 * The work's own columns that hold more than one value (`db/init/06-works.sql`,
 * #2651), spelled once for every reader and writer.
 *
 * When it was made: a date of the period block (`PlaceDate`,
 * `@tyr/shared/lifetime`) in five columns, `made_year` to `made_circa`, that
 * move together as one claim (`made`). The Mona Lisa's is about 1503, the
 * earliest year its inception is bounded by (#2724); a bronze stated to its
 * century and bounded by nothing holds the century and never a year it was not
 * given.
 *
 * Where it was dug up: the item and its label (`found_at_item`,
 * `found_at_label`), which the Rosetta Stone holds as Fort Julien.
 */

import type { DateSpan, PlaceDate } from '@tyr/shared/lifetime';

/** The five columns, in the order `madeParams` binds them. */
export const MADE_COLUMNS = ['made_year', 'made_month', 'made_day', 'made_span', 'made_circa'] as const;

/** A made date as its five columns bind, every one null (circa false) where none is stated. */
export function madeParams(made: PlaceDate | null): [number | null, number | null, number | null, DateSpan | null, boolean] {
  return made ? [made.year, made.month, made.day, made.span, made.circa] : [null, null, null, null, false];
}

/** A row's five columns as the date, or null where it holds no year. */
export function madeOfRow(row: {
  made_year: number | null; made_month: number | null; made_day: number | null; made_span: string | null; made_circa: boolean;
}): PlaceDate | null {
  if (row.made_year === null) return null;
  return {
    year: row.made_year, month: row.made_month, day: row.made_day,
    span: row.made_span as DateSpan | null, circa: row.made_circa,
  };
}

/**
 * The made date of the work aliased `alias` as one JSON value, in the shape
 * `PlaceDate` names, or SQL NULL where the work holds none: what a read that
 * answers the date whole selects.
 */
export const madeJsonSql = (alias: string): string => `CASE WHEN ${alias}.made_year IS NULL THEN NULL
  ELSE json_build_object('year', ${alias}.made_year, 'month', ${alias}.made_month, 'day', ${alias}.made_day,
                         'span', ${alias}.made_span, 'circa', ${alias}.made_circa) END`;

/**
 * The find spot of the work aliased `alias` as `{ qid, label }`, or SQL NULL
 * where the work names none: what a read that answers it whole selects.
 */
export const findSpotJsonSql = (alias: string): string => `CASE WHEN ${alias}.found_at_item IS NULL THEN NULL
  ELSE json_build_object('qid', ${alias}.found_at_item, 'label', COALESCE(${alias}.found_at_label, ${alias}.found_at_item)) END`;
