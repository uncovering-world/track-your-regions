/**
 * The marks of a place's closure, conditions and season (#2649, mock V3,
 * ADR-0267 and ADR-0274, decision 5 of each) on a list's row, a Discover card
 * a place's card and the map's hover card: "Closed until 2027", "In ruins since 1943" and "Not in
 * worship since 1958" (everywhere but a place's card), "Open from May to
 * September". The closure is a reader's first question about going, so it
 * comes first and in the warning colour; a condition and a season are
 * information, since a ruin and a place not in worship are open to visit.
 * Nothing renders where the place holds none.
 *
 * A closure or a season of a named part of the place is no mark (#3378,
 * ADR-0321): the place is open, so its card alone says it, in a plain line
 * under the marks ("Closed: the inside of the pyramid"), and no list does.
 */

import { Box, Chip, Tooltip, Typography } from '@mui/material';
import type { ClosureMark, ConditionMark, Experience, ExperienceDetail, SeasonMark } from '../../api/experiences';
import { closureLabel, closureReason, partClosureLabel, partSeasonLabel, seasonLabel } from './closureWords';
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

/** The card's lines for the named parts of the place: which are closed today, then which open in some months. */
function PartLines({ closures, seasons }: { closures: ExperienceDetail['part_closures']; seasons: ExperienceDetail['part_seasons'] }) {
  if (closures.length === 0 && seasons.length === 0) return null;
  return (
    <Box sx={{ mb: 1 }}>
      {closures.map((closure) => {
        const reason = closureReason(closure);
        return (
          // As on the chip: the reason is the tooltip's alone, so the line takes focus where it has one.
          <Tooltip key={closure.part} title={reason ?? ''} disableHoverListener={!reason} disableFocusListener={!reason} describeChild>
            <Typography variant="caption" component="p" sx={{ width: 'fit-content' }} {...(reason ? { tabIndex: 0 } : {})}>
              {partClosureLabel(closure)}
            </Typography>
          </Tooltip>
        );
      })}
      {seasons.map((season) => (
        <Typography key={season.part} variant="caption" component="p">{partSeasonLabel(season)}</Typography>
      ))}
    </Box>
  );
}

/**
 * The marks on a line of their own, above a place's dates line on its card;
 * nothing where it holds neither. A condition is not among them: the dates
 * line right below says it, to the day ("In ruins since 22 Nov 1943", "Not in
 * worship 1935–2020"), and a card says it once. The closure is the one of the
 * date the lists are read as of: the place's own today (`details`), and as of a
 * past year its row's, which was read on that year's days. A row of a crowded
 * city's tail then carries no closure (`useRegionTail`). The lines of its named
 * parts follow; a part's closure is read on today alone, so a card read as of a
 * past year says none.
 */
export function OpeningMarksLine({ row, details }: {
  row: Pick<Experience, 'closure'>; details: (Omit<OpeningMarksProps, 'ruin' | 'secular'> & Partial<Pick<ExperienceDetail, 'part_closures' | 'part_seasons'>>) | undefined;
}) {
  const today = usePastYear() === null;
  const closure = today ? details?.closure : row.closure;
  const season = details?.season;
  return (
    <>
      {(closure || season) && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
          <OpeningMarks closure={closure} season={season} />
        </Box>
      )}
      <PartLines closures={(today && details?.part_closures) || []} seasons={details?.part_seasons ?? []} />
    </>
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
