/**
 * What a source read of a place of worship's being out of worship (#3254),
 * as the held-period card's worship question shows it: one row per period the
 * source states, what it was read as, its value and the page it was read
 * from. A class that dates nothing reads "Class · secularized church" and
 * "Since · not stated" (Sainte-Chapelle); a span a use states reads "Used as ·
 * hospital since 1154" (I Gesuiti).
 */

import { Box, Link, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { alpha } from '@mui/material/styles';
import type { HeldPeriod } from '../../api/curation';
import { periodDays } from '../shared/stayWords';

/** One row of the table: what was read, its value, and whether the value is the one the question turns on. */
export interface WorshipRow {
  read: string;
  value: string;
  marked: boolean;
}

/** The rows of the source's periods: each a class or a use it was read as, and a start it does not state. */
export function worshipRows(proposed: HeldPeriod['proposed']): WorshipRow[] {
  return proposed.flatMap((period) => {
    // A use statement may date its end alone: the start it does not state names no property.
    const read = (period.from ?? period.until)?.property === 'P366' ? 'Used as' : 'Class';
    const what = period.classLabel ?? 'not named';
    if (!period.from && !period.ended) {
      return [{ read, value: what, marked: true }, { read: 'Since', value: 'not stated', marked: false }];
    }
    return [{ read, value: `${what} ${periodDays(period.from, period.ended, period.until)}`, marked: true }];
  });
}

/** The table, with the item read linked on each row it read from: its Wikidata page, else the source by name. */
export function WorshipReadTable({ held, href }: { held: HeldPeriod; href: string | null }) {
  return (
    <Table size="small" sx={{ maxWidth: 520 }}>
      <TableHead>
        <TableRow><TableCell>Read</TableCell><TableCell>Value</TableCell><TableCell>Read from</TableCell></TableRow>
      </TableHead>
      <TableBody>
        {worshipRows(held.proposed).map((row, index) => (
          <TableRow key={`${row.read}-${index}`}>
            <TableCell>{row.read}</TableCell>
            <TableCell sx={row.marked ? undefined : { color: 'text.secondary' }}>
              {row.marked ? <Box component="mark" sx={{ bgcolor: (theme) => alpha(theme.palette.warning.main, 0.18), color: 'inherit', px: 0.5, borderRadius: 0.5 }}>{row.value}</Box> : row.value}
            </TableCell>
            <TableCell>
              {row.marked && (href ? <Link href={href} target="_blank" rel="noopener noreferrer">Wikidata</Link> : held.source)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
