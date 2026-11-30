/**
 * The marks of a place's closure and season (#2649, mock V3) on a list's row,
 * a Discover card and a place's card: "Closed until 2027", "Open from May to
 * September". The closure is a reader's first question about going, so it
 * comes first and in the warning colour; the season is information. Nothing
 * renders where the place holds neither.
 */

import { Box, Chip, Tooltip } from '@mui/material';
import type { ClosureMark, SeasonMark } from '../../api/experiences';
import { closureLabel, closureReason, seasonLabel } from './closureWords';

interface OpeningMarksProps {
  closure?: ClosureMark | null;
  season?: SeasonMark | null;
}

const CHIP_SX = { height: 18, fontSize: '0.6rem', fontWeight: 700, '& .MuiChip-label': { px: 0.5 } } as const;

export function OpeningMarks({ closure, season }: OpeningMarksProps) {
  if (!closure && !season) return null;
  const reason = closure ? closureReason(closure) : null;
  return (
    <>
      {closure && (
        // The reason is the tooltip's alone, so a keyboard reaches it too: the chip
        // takes focus where it has one, and the reason describes the label rather
        // than replacing it.
        <Tooltip title={reason ?? ''} disableHoverListener={!reason} disableFocusListener={!reason} describeChild>
          <Chip
            label={closureLabel(closure)} size="small" color="warning" variant="outlined" sx={CHIP_SX}
            {...(reason ? { tabIndex: 0 } : {})}
          />
        </Tooltip>
      )}
      {season && <Chip label={seasonLabel(season)} size="small" variant="outlined" sx={CHIP_SX} />}
    </>
  );
}

/** The marks on a line of their own, above a place's dates line on its card; nothing where it holds neither. */
export function OpeningMarksLine({ closure, season }: OpeningMarksProps) {
  if (!closure && !season) return null;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
      <OpeningMarks closure={closure} season={season} />
    </Box>
  );
}
