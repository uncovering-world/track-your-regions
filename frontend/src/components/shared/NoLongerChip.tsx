/**
 * The mark of a place in its kind's section (ADR-0217 decision 7, #2649, mock
 * V5): what ended, to the year on the chip and to its precision in the
 * tooltip. Nelson's Pillar reads "Destroyed in 1966", "Destroyed on 8 March
 * 1966."; Liverpool "Delisted in 2021", "UNESCO delisted it on 21 July 2021.".
 * Machu Picchu, not yet listed in Peru as of 1980, "Inscribed in 1983".
 * A place today's lists hold carries no mark, and an object a run merely
 * flagged as absent none either: a source outage must not change what anyone
 * sees.
 */

import { Chip, Tooltip } from '@mui/material';
import { noLongerWords } from './noLongerWords';
import type { SectionMark } from './sectionMarks';

interface NoLongerChipProps {
  mark: SectionMark;
  /** The kind whose section the place is in: "Closed as an art museum". */
  kindId: number;
  kindName: string;
}

export function NoLongerChip({ mark, kindId, kindName }: NoLongerChipProps) {
  const { label, title } = noLongerWords(mark, kindId, kindName);
  return (
    <Tooltip title={title}>
      <Chip
        label={label}
        size="small"
        color={mark.cause === 'delisted' || mark.cause === 'not-yet' ? 'default' : 'warning'}
        variant="outlined"
        sx={{ height: 18, fontSize: '0.6rem', fontWeight: 700, '& .MuiChip-label': { px: 0.5 } }}
      />
    </Tooltip>
  );
}
