/**
 * A date of the period block (`db/init/05-time.sql`) as the columns a period
 * row holds of one end, and back: the one spelling the writers of a record's
 * periods share (`heritageWriter.ts`, `listingWriter.ts`).
 */

import type { SourcedDate } from './placePeriodsWriter.js';

/** One end of a period as its row's columns, `from_*` or `until_*`; every column null where the end is not known. */
export const dateColumns = (prefix: 'from' | 'until', date: SourcedDate | null): Record<string, unknown> => ({
  [`${prefix}_year`]: date?.year ?? null, [`${prefix}_month`]: date?.month ?? null, [`${prefix}_day`]: date?.day ?? null,
  [`${prefix}_span`]: date?.span ?? null, [`${prefix}_circa`]: date?.circa ?? false,
  [`${prefix}_property`]: date?.property ?? null, [`${prefix}_statement`]: date?.statement ?? null,
});

/** A stored end's columns as a date, or null where the end has no year. */
export function dateOf(row: Record<string, unknown>, prefix: 'from' | 'until'): SourcedDate | null {
  if (row[`${prefix}_year`] === null) return null;
  return {
    year: row[`${prefix}_year`] as number, month: row[`${prefix}_month`] as number | null,
    day: row[`${prefix}_day`] as number | null, span: row[`${prefix}_span`] as SourcedDate['span'],
    circa: row[`${prefix}_circa`] as boolean, property: row[`${prefix}_property`] as string | null,
    statement: row[`${prefix}_statement`] as string | null,
  };
}
