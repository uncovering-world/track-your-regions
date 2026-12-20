/**
 * The marks of a place's closure, ruin and season (#2649, mock V3, ADR-0267
 * decision 5) on a list's row, a Discover card and a place's card: "Closed
 * until 2027", "In ruins since 1943" (on a row and a Discover card), "Open
 * from May to September". The
 * closure is a reader's first question about going, so it comes first and in
 * the warning colour; a ruin and a season are information, since a ruin is
 * open to visit. Nothing renders where the place holds none.
 */

import { Box, Chip, Tooltip } from '@mui/material';
import type { ClosureMark, RuinMark, SeasonMark } from '../../api/experiences';
import { closureLabel, closureReason, seasonLabel } from './closureWords';
import { ruinLabel } from './noLongerWords';

interface OpeningMarksProps {
  closure?: ClosureMark | null;
  season?: SeasonMark | null;
  ruin?: RuinMark | null;
}

const CHIP_SX = { height: 18, fontSize: '0.6rem', fontWeight: 700, '& .MuiChip-label': { px: 0.5 } } as const;

export function OpeningMarks({ closure, season, ruin }: OpeningMarksProps) {
  if (!closure && !season && !ruin) return null;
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
      {ruin && <Chip label={ruinLabel(ruin)} size="small" variant="outlined" sx={CHIP_SX} />}
      {season && <Chip label={seasonLabel(season)} size="small" variant="outlined" sx={CHIP_SX} />}
    </>
  );
}

/**
 * The marks on a line of their own, above a place's dates line on its card;
 * nothing where it holds neither. A ruin is not among them: the dates line
 * right below says it, to the day ("In ruins since 22 Nov 1943"), and a card
 * says it once.
 */
export function OpeningMarksLine({ closure, season }: Omit<OpeningMarksProps, 'ruin'>) {
  if (!closure && !season) return null;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
      <OpeningMarks closure={closure} season={season} />
    </Box>
  );
}
