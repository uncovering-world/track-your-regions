/**
 * What a list read says about a site being in danger: whether a stay on the
 * List of World Heritage in Danger is open, and since what year
 * (`db/inscription.ts`, #2648). The badge needs both. One place, because more
 * than one select list asks it: the by-region list and its `includeChildren`
 * twin, and the review queue's object context.
 */

import { dangerSinceSql, inDangerSql } from '../../db/inscription.js';

/**
 * The columns the fields below are read from, for a select list: NULL and
 * false where the place holds no World Heritage membership a reader is shown,
 * so a site judged former (delisted) or refused draws no badge.
 */
export function dangerSelectSql(alias = 'e'): string {
  return `${inDangerSql(alias)} AS in_danger, ${dangerSinceSql(alias)} AS danger_since`;
}

/** A row as `pg` hands it back, carrying whatever else the select list asked for. */
type ExperienceRow = Record<string, unknown>;

/**
 * The row a reader gets: the flag as a boolean, false on a row whose select
 * list did not ask, and the year only where the site is in danger.
 */
export function withDangerFields<T extends ExperienceRow>(
  row: T,
): T & { in_danger: boolean; danger_since: number | null } {
  const flag = row.in_danger === true;
  return { ...row, in_danger: flag, danger_since: flag ? (row.danger_since as number | null) ?? null : null };
}
