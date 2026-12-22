import type { ReactNode } from 'react';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';

export interface Fact {
  /** What the row is about, its first cell and its heading. */
  name: string;
  /** Under the name, in small: the hosts of a company, say. */
  detail?: ReactNode;
  cells: readonly ReactNode[];
}

/**
 * Facts that line up, one row each. On a phone a row becomes a block, each
 * cell under its column's name, since three columns of sentences do not fit
 * beside each other there. The roles are spelled because a browser drops a
 * table's own once its rows are drawn as blocks.
 */
export function FactTable({ label, columns, facts }: { label: string; columns: readonly string[]; facts: readonly Fact[] }) {
  const phone = { display: { xs: 'block', sm: 'table-cell' }, borderBottomWidth: { xs: 0, sm: 1 }, px: { xs: 0, sm: 1 }, py: { xs: 0.25, sm: 1 } };
  return (
    <TableContainer sx={{ my: 2 }}>
      <Table size="small" role="table" aria-label={label} sx={{ display: { xs: 'block', sm: 'table' }, tableLayout: 'fixed' }}>
        <TableHead role="rowgroup" sx={{ display: { xs: 'none', sm: 'table-header-group' } }}>
          <TableRow role="row">
            {columns.map((column, at) => <TableCell key={column} role="columnheader" sx={{ px: 1, width: at === 0 ? '22%' : undefined }}>{column}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody role="rowgroup" sx={{ display: { xs: 'block', sm: 'table-row-group' } }}>
          {facts.map(({ name, detail, cells }) => (
            <TableRow
              key={name} role="row"
              sx={{ display: { xs: 'block', sm: 'table-row' }, py: { xs: 1.5, sm: 0 }, borderBottom: { xs: '1px solid', sm: 0 }, borderBottomColor: { xs: 'divider' } }}
            >
              <TableCell component="th" scope="row" role="rowheader" sx={{ ...phone, fontWeight: 600, verticalAlign: 'top' }}>
                {name}
                {detail}
              </TableCell>
              {cells.map((cell, at) => (
                <TableCell key={columns[at + 1]} role="cell" sx={{ ...phone, verticalAlign: 'top' }}>
                  <Typography variant="caption" component="div" color="text.secondary" sx={{ display: { sm: 'none' } }}>
                    {columns[at + 1]}
                  </Typography>
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
