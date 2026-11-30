/**
 * "What we read about it, and where": a review card's evidence, folded under
 * its answers (the maintainer, 2026-11-30). Each row is a fact, what it says
 * in one or more columns, and the source it was read from, linked. Closed until
 * a curator opens it. A line that explains the table folds with it
 * (`caption`); what must be visible without a click, a source's credit, stands
 * under it as `footer`.
 *
 * The closure card reads one column, what OpenStreetMap says; the admission
 * cards read the place against the bar and the kind's median.
 */

import { useState, type ReactNode } from 'react';
import { Box, Collapse, Link, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';

export interface ReadRow {
  /** The fact: "Opening hours", "Wikipedia editions". */
  label: ReactNode;
  /** What it says, one cell per column. */
  cells: ReactNode[];
  /** Where it was read, linked. */
  source: ReactNode;
}

const HEAD = { color: 'text.secondary', fontWeight: 500, whiteSpace: 'nowrap' } as const;

export function ReadFold({ columns, rows, caption, footer }: {
  /** The headings of the columns between the fact and its source: "Says"; "Aqua Claudia", "The bar". */
  columns: ReactNode[];
  rows: ReadRow[];
  caption?: ReactNode;
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Box sx={{ mt: 1.5 }}>
      <Link component="button" type="button" variant="body2" underline="hover" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        What we read about it, and where
      </Link>
      <Collapse in={open}>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ mt: 0.75 }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ ...HEAD, pl: 0 }}>What</TableCell>
                {columns.map((column, i) => <TableCell key={i} sx={HEAD}>{column}</TableCell>)}
                <TableCell sx={HEAD}>Source</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow key={i}>
                  <TableCell sx={{ color: 'text.secondary', whiteSpace: 'nowrap', width: '1%', pl: 0 }}>{row.label}</TableCell>
                  {row.cells.map((cell, j) => <TableCell key={j}>{cell}</TableCell>)}
                  <TableCell sx={{ whiteSpace: 'nowrap', width: '1%' }}>{row.source}</TableCell>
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
