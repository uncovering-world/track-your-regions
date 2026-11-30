/**
 * The row that ends a kind's list where the region holds places that no
 * longer stand there or are no longer listed (ADR-0217 decision 7, #2649, mock
 * V1): "No longer there · 1", what it holds on the ⓘ. A click opens its places
 * under it, in the same list, and shows them on the map; a second click folds
 * it. Drawn by Map mode's region list and by Discover's kind list.
 *
 * Second-order by its looks as by its place, as a crowded city's tail is: a
 * quiet caption, indented, where the group's own rows are titles. Its places
 * are drawn by `NoLongerPlace`, the list's own rows set apart by the indent.
 */

import { Box, ListItemButton, Tooltip, Typography } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import type { ReactNode } from 'react';

/** The indent and rule that set a section apart from its kind's rows. */
const SECTION_INSET = { ml: 2, borderLeft: '3px solid', borderColor: 'divider' } as const;

/** What the row draws: the section's heading, what it holds, how many, whether it is open. */
export interface NoLongerRowSection {
  kindId: number;
  heading: string;
  info: string;
  count: number;
  open: boolean;
}

interface NoLongerRowProps {
  section: NoLongerRowSection;
  onToggle: (kindId: number) => void;
}

export function NoLongerRow({ section, onToggle }: NoLongerRowProps) {
  return (
    <Box sx={SECTION_INSET}>
      <ListItemButton
        dense
        onClick={() => onToggle(section.kindId)}
        aria-expanded={section.open}
        sx={{ py: 0.75, pl: 1.5, gap: 1 }}
      >
        <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
          {section.heading} · {section.count}
        </Typography>
        <Tooltip title={section.info} describeChild placement="top-start">
          <InfoOutlined aria-label={section.info} sx={{ fontSize: 14, color: 'text.disabled' }} />
        </Tooltip>
        <Box sx={{ flex: 1 }} />
        {section.open ? <ExpandLess fontSize="small" color="action" /> : <ExpandMore fontSize="small" color="action" />}
      </ListItemButton>
    </Box>
  );
}

/** One place of an open section: the list's own row, inside the section's indent. */
export function NoLongerPlace({ children }: { children: ReactNode }) {
  return <Box sx={SECTION_INSET}>{children}</Box>;
}
