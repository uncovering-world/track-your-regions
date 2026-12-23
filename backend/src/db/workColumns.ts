/**
 * The work's own columns that hold more than one value (`db/init/06-works.sql`,
 * #2651), spelled once for every reader and writer.
 *
 * When it was made: a made date (`MadeDate`, `@tyr/shared/lifetime`) in ten
 * columns that move together as one claim (`made`), `made_year` to `made_circa`
 * for its one date or its first, and `made_until_year` to `made_until_circa`
 * for the last of a range (#3354, ADR-0306). The *Last Supper* holds 1494 and
 * 1498; a bronze stated to its century and bounded by nothing holds the century
 * and never a year it was not given.
 *
 * Where it was dug up: the item and its label (`found_at_item`,
 * `found_at_label`), which the Rosetta Stone holds as Fort Julien.
 */

import type { DateSpan, MadeDate, PlaceDate } from '@tyr/shared/lifetime';

/** The type each part of a date is held in, in the order `dateParams` binds them. */
const PART_TYPES = [['year', 'integer'], ['month', 'smallint'], ['day', 'smallint'], ['span', 'varchar'], ['circa', 'boolean']] as const;

/** The columns of a made date with their types, in the order `madeParams` binds them. */
const MADE_TYPES = (['made', 'made_until'] as const).flatMap((end) =>
  PART_TYPES.map(([part, type]) => [`${end}_${part}` as const, type] as const));

export const MADE_COLUMNS = MADE_TYPES.map(([column]) => column);

type DateParam = number | DateSpan | boolean | null;

const dateParams = (date: PlaceDate | null | undefined): DateParam[] =>
  (date ? [date.year, date.month, date.day, date.span, date.circa] : [null, null, null, null, false]);

/** A made date as its columns bind, every one null (circa false) where a date is not stated. */
export const madeParams = (made: MadeDate | null): DateParam[] => [...dateParams(made), ...dateParams(made?.until)];

/** The placeholders of `madeParams` bound from `$first` on, each cast to its column's type. */
export const madeBinds = (first: number): string[] => MADE_TYPES.map(([, type], i) => `$${first + i}::${type}`);

/** The made columns as a row is read. */
export interface MadeRow {
  made_year: number | null; made_month: number | null; made_day: number | null; made_span: string | null; made_circa: boolean;
  made_until_year: number | null; made_until_month: number | null; made_until_day: number | null;
  made_until_span: string | null; made_until_circa: boolean;
}

/** A row's columns as the made date, or null where it holds no year. */
export function madeOfRow(row: MadeRow): MadeDate | null {
  if (row.made_year === null) return null;
  const made: MadeDate = {
    year: row.made_year, month: row.made_month, day: row.made_day, span: row.made_span as DateSpan | null, circa: row.made_circa,
  };
  if (row.made_until_year === null) return made;
  return {
    ...made,
    until: {
      year: row.made_until_year, month: row.made_until_month, day: row.made_until_day,
      span: row.made_until_span as DateSpan | null, circa: row.made_until_circa,
    },
  };
}

/** The date held in the columns `prefix` starts, as JSON. */
function dateJsonSql(prefix: string): string {
  const parts = PART_TYPES.map(([part]) => `'${part}', ${prefix}_${part}`);
  return `jsonb_build_object(${parts.join(', ')})`;
}

/**
 * The made date of the work aliased `alias` as one JSON value, in the shape
 * `MadeDate` names (`until` only on a range), or SQL NULL where the work holds
 * none: what a read that answers the date whole selects.
 */
export function madeJsonSql(alias: string): string {
  const [first, last] = ['made', 'made_until'].map((end) => dateJsonSql(`${alias}.${end}`));
  return `CASE WHEN ${alias}.made_year IS NOT NULL THEN ${first}
  || CASE WHEN ${alias}.made_until_year IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('until', ${last}) END END`;
}

/**
 * The find spot of the work aliased `alias` as `{ qid, label }`, or SQL NULL
 * where the work names none: what a read that answers it whole selects.
 */
export const findSpotJsonSql = (alias: string): string => `CASE WHEN ${alias}.found_at_item IS NULL THEN NULL
  ELSE json_build_object('qid', ${alias}.found_at_item, 'label', COALESCE(${alias}.found_at_label, ${alias}.found_at_item)) END`;
