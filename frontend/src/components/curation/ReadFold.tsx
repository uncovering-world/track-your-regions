/**
 * "What we read about it, and where": a review card's evidence, folded under
 * its answers (the maintainer, 2026-11-30). Each row is a fact, what it says
 * in one or more columns, and the source it was read from, linked. Closed until
 * a curator opens it. A line that explains the table folds with it
 * (`caption`); what must be visible without a click, a source's credit, stands
 * under it as `footer`.
 *
 * Unfolded (`folded={false}`) it is a card's own table of what was read
 * (#2703): Field | Read | Read from, on the closure and arrival cards, whose
 * facts are what the curator answers about and so wait behind no click. A
 * table about one thing is headed by it (`field`): the hand placement card's
 * is headed by its world view and sets a region then beside it now, and as
 * its rows name no source it draws no "Read from" column.
 */

import { useState, type ReactNode } from 'react';
import { Box, Collapse, Link, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';

export interface ReadRow {
  /** The fact: "Opening hours", "Wikipedia editions". */
  label: ReactNode;
  /** What it says, one cell per column. */
  cells: ReactNode[];
  /** Where it was read, linked; a table whose rows name none draws no "Read from" column. */
  source?: ReactNode;
}

const HEAD = { color: 'text.secondary', fontWeight: 500, whiteSpace: 'nowrap' } as const;

/**
 * A narrow card (a phone) draws a one-column table as a list: each fact's name, then
 * what it says, then where it was read, rather than three columns a word wide.
 * A table of several columns compares across them, so it keeps its grid and scrolls.
 */
const NARROW = '@container (max-width: 520px)';
const LISTED = {
  [NARROW]: {
    display: 'block',
    '& thead': { display: 'none' },
    '& tbody, & tr': { display: 'block' },
    '& tr': { py: 1, borderBottom: 1, borderColor: 'divider' },
    '& td': { display: 'block', border: 0, p: 0, width: 'auto', whiteSpace: 'normal' },
    '& td + td': { mt: 0.25 },
  },
} as const;

export function ReadFold({
  columns, rows, caption, footer, folded = true, field = 'Field', title = 'What we read about it, and where', openAtFirst = false,
}: {
  /** The headings of the columns between the fact and its source: "Says"; "Aqua Claudia", "The bar". */
  columns: ReactNode[];
  /** The heading of the facts' column, "Field" unless the table is about one thing: "Wikivoyage Regions". */
  field?: ReactNode;
  rows: ReadRow[];
  caption?: ReactNode;
  footer?: ReactNode;
  /** Whether the table waits behind its title; unfolded it is the card's own table. */
  folded?: boolean;
  /** The words that fold it, where the table is about something else than what was read: "What each place is". */
  title?: ReactNode;
  /** A folded table drawn open, which its title folds: the near-places card's few places (#2829). */
  openAtFirst?: boolean;
}) {
  const [open, setOpen] = useState(openAtFirst);
  const sourced = rows.some((row) => row.source !== undefined);
  return (
    <Box sx={{ mt: folded ? 1.5 : 0 }}>
      {folded && (
        <Link component="button" type="button" variant="body2" underline="hover" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {title}
        </Link>
      )}
      <Collapse in={!folded || open}>
        <Box sx={{ overflowX: 'auto', containerType: 'inline-size' }}>
          <Table size="small" sx={{ mt: 0.75, ...(columns.length === 1 ? LISTED : {}) }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ ...HEAD, pl: 0 }}>{field}</TableCell>
                {columns.map((column, i) => <TableCell key={i} sx={HEAD}>{column}</TableCell>)}
                {sourced && <TableCell sx={HEAD}>Read from</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow key={i}>
                  <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap', width: '1%', pl: 0, verticalAlign: 'top' }}>{row.label}</TableCell>
                  {row.cells.map((cell, j) => <TableCell key={j} sx={{ verticalAlign: 'top' }}>{cell}</TableCell>)}
                  {sourced && <TableCell sx={{ whiteSpace: 'nowrap', width: '1%', verticalAlign: 'top' }}>{row.source}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
        {caption}
      </Collapse>
      {footer}
    </Box>
  );
}
