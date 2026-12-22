/**
 * How a review card's tables turn into blocks where the card is narrower than
 * their columns: one width, one label and one block for the place's own fields
 * (`FieldRows`), the works that left (`LeftWorkRows`), its parts' facts
 * (`FactTable`) and what arrived under it (`ArrivedTable`).
 *
 * The width is the card's, read by a container query, since the card sits
 * beside the queue's list on a laptop. What reads it stands in a box of
 * `STACK_CONTAINER`: `FieldTable`'s own, and `GatedRow`'s for the parts' tables,
 * so the tables of one card stack together.
 *
 * A stacked table's header is gone, for a screen reader too, and a browser may
 * no longer read the blocks as a table. So the cell that says what a row is stays its row's header,
 * and each value carries its column's name (`StackLabel`), which is read aloud.
 */

import { Box } from '@mui/material';

/** The card's narrow shape, where a row stacks: under this width the columns do not fit. */
export const STACKED = '@container (max-width: 720px)';

/** The box whose width `STACKED` reads. */
export const STACK_CONTAINER = { containerType: 'inline-size' } as const;

export const SMALL = { fontSize: 13, lineHeight: 1.45 } as const;

/** A row as a block, ruled off from the one above it. */
export const STACKED_ROW = { display: 'block', borderTop: 1, borderColor: 'divider', py: 1 } as const;

/** A cell as a line of its row's block: its label, then its value. */
export const STACKED_CELL = { display: 'flex', alignItems: 'baseline', width: 'auto', py: 0.5, pr: 0, border: 0 } as const;

/** A value's cell where the value may open with a picture, whose baseline is its foot: the label stands at its top. */
export const STACKED_VALUE = { ...STACKED_CELL, alignItems: 'flex-start' } as const;

/** A row's answers side by side under its values, where a column of its own stands them one over the other. */
export const STACKED_ANSWERS = { [STACKED]: { flexDirection: 'row', flexWrap: 'wrap', gap: 0.75 } } as const;

/** A value's column, named before it where the row stacks; the header names the columns otherwise. */
export function StackLabel({ children }: { children: string }) {
  return (
    <Box component="span" sx={{ display: 'none', [STACKED]: { display: 'inline-block', minWidth: 72, pr: 1, flex: 'none', color: 'text.secondary', ...SMALL } }}>
      {children}
    </Box>
  );
}
