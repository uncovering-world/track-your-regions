/**
 * The marks of a place's closure, conditions and season (#2649, mock V3,
 * ADR-0267 and ADR-0274, decision 5 of each) on a list's row, a Discover card
 * a place's card and the map's hover card: "Closed until 2027", "In ruins since 1943" and "Not in
 * worship since 1958" (everywhere but a place's card), "Open from May to
 * September". The closure is a reader's first question about going, so it
 * comes first and in the warning colour; a condition and a season are
 * information, since a ruin and a place not in worship are open to visit.
 * Nothing renders where the place holds none.
 */

import { Box, Chip, Tooltip } from '@mui/material';
import type { ClosureMark, ConditionMark, Experience, SeasonMark } from '../../api/experiences';
import { closureLabel, closureReason, seasonLabel } from './closureWords';
import { conditionLabel } from './noLongerWords';
import { usePastYear } from './pastYear';

interface OpeningMarksProps {
  closure?: ClosureMark | null;
  season?: SeasonMark | null;
  ruin?: ConditionMark | null;
  secular?: ConditionMark | null;
}

/** The marks a list's row carries, as a hover card is handed them. */
export type RowMarks = Pick<Experience, 'closure' | 'season' | 'ruin' | 'secular'>;

/** The marks of a row, for the hover card of its place: what the row itself reads. */
export function marksOfRow({ closure, season, ruin, secular }: RowMarks): RowMarks {
  return { closure, season, ruin, secular };
}

const CHIP_SX = { height: 18, fontSize: '0.6rem', fontWeight: 700, '& .MuiChip-label': { px: 0.5 } } as const;

/** `withReason` is false where no pointer reaches the chip, so it takes no tooltip and no focus: a hover card. */
export function OpeningMarks({ closure, season, ruin, secular, withReason = true }: OpeningMarksProps & { withReason?: boolean }) {
  if (!closure && !season && !ruin && !secular) return null;
  const reason = closure && withReason ? closureReason(closure) : null;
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
 * worship 1935–2020"), and a card says it once. The closure is the one of the
 * date the lists are read as of: the place's own today (`details`), and as of a
 * past year its row's, which was read on that year's days. A row of a crowded
 * city's tail then carries no closure (`useRegionTail`).
 */
export function OpeningMarksLine({ row, details }: {
  row: Pick<Experience, 'closure'>; details: Omit<OpeningMarksProps, 'ruin' | 'secular'> | undefined;
}) {
  const closure = usePastYear() === null ? details?.closure : row.closure;
  const season = details?.season;
  if (!closure && !season) return null;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
      <OpeningMarks closure={closure} season={season} />
    </Box>
  );
}

/**
 * The marks on a line of their own on a map's hover card, in the words of the
 * place's list row; nothing where the row carries none. The card has no dates
 * line, so a condition is said here.
 */
export function HoverMarks({ marks }: { marks: RowMarks | undefined }) {
  if (!marks || !Object.values(marks).some(Boolean)) return null;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
      <OpeningMarks {...marks} withReason={false} />
    </Box>
  );
}
