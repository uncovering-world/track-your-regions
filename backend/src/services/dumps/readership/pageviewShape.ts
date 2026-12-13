/**
 * The shape of a monthly page views file readership relies on (#2077),
 * checked on the file's first records before anything is staged
 * (`shapeChecked` in `../shapeCheck.ts`). `parsePageviewLine` reads a line
 * from its end: the daily counts last, the month's total before them, the
 * access method before that. A file that moved or renamed those columns would
 * read as no Wikipedia line at all, since the parse answers null for a line it
 * cannot read as for another project's, and a month would be kept empty.
 *
 * The rule reads every project's line, not only Wikipedia's: the file is
 * sorted by project, so its first records are mostly other projects', and
 * every project's line has the same columns.
 */

import { SAMPLE_RECORDS, SHAPE_TOLERANCE, type DumpShape } from '../shapeCheck.js';
import { pageviewColumns } from './pageviewLine.js';

/** A day's count as the line encodes it: a letter from `A` (the 1st) to `_` (the 31st), then the count. */
const DAILY = /^(?:[A-Z[\\\]^_]\d+)+$/;

export const PAGEVIEW_SHAPE: DumpShape = {
  sample: SAMPLE_RECORDS,
  tolerance: SHAPE_TOLERANCE,
  rules: [{
    missing: "a line's access method, month's total and daily counts are not where readership reads them, from its end",
    holds: (line) => {
      if (line === '') return null;
      const columns = pageviewColumns(line);
      return columns !== null && DAILY.test(columns.daily);
    },
  }],
};
