/**
 * The marks of a place's closure, conditions and season (#2649, mock V3,
 * ADR-0267 and ADR-0274, decision 5 of each) on a list's row, a Discover card
 * and a place's card: "Closed until 2027", "In ruins since 1943" and "Not in
 * worship since 1958" (on a row and a Discover card), "Open from May to
 * September". The closure is a reader's first question about going, so it
 * comes first and in the warning colour; a condition and a season are
 * information, since a ruin and a place not in worship are open to visit.
 * Nothing renders where the place holds none.
 */

import { Box, Chip, Tooltip } from '@mui/material';
import type { ClosureMark, ConditionMark, SeasonMark } from '../../api/experiences';
import { closureLabel, closureReason, seasonLabel } from './closureWords';
import { conditionLabel } from './noLongerWords';

interface OpeningMarksProps {
  closure?: ClosureMark | null;
  season?: SeasonMark | null;
  ruin?: ConditionMark | null;
  secular?: ConditionMark | null;
}

const CHIP_SX = { height: 18, fontSize: '0.6rem', fontWeight: 700, '& .MuiChip-label': { px: 0.5 } } as const;

export function OpeningMarks({ closure, season, ruin, secular }: OpeningMarksProps) {
  if (!closure && !season && !ruin && !secular) return null;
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
      {ruin && <Chip label={conditionLabel('ruined', ruin)} size="small" variant="outlined" sx={CHIP_SX} />}
      {secular && <Chip label={conditionLabel('secular', secular)} size="small" variant="outlined" sx={CHIP_SX} />}
      {season && <Chip label={seasonLabel(season)} size="small" variant="outlined" sx={CHIP_SX} />}
    </>
  );
}

/**
 * The marks on a line of their own, above a place's dates line on its card;
 * nothing where it holds neither. A condition is not among them: the dates
 * line right below says it, to the day ("In ruins since 22 Nov 1943", "Not in
 * worship 1935–2020"), and a card says it once.
 */
export function OpeningMarksLine({ closure, season }: Omit<OpeningMarksProps, 'ruin' | 'secular'>) {
  if (!closure && !season) return null;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
      <OpeningMarks closure={closure} season={season} />
    </Box>
  );
}
