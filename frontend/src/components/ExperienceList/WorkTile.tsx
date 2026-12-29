import { memo, type ReactNode } from 'react';
import { Box, ButtonBase, Tooltip, styled } from '@mui/material';
import type { ExperienceTreasure } from '../../api/experiences';
import { creatorsBrief } from '../../utils/creatorList';
import { FindOriginLine } from '../shared/FindOriginLine';
import { madeWords } from '../shared/periodWords';
import { WallTile, type Pointed } from '../shared/PictureWall';
import { TickCircle } from './PlaceTick';

/** A work as a wall shows it: a place's own holds more of it than a region's wall reads. */
export type WallWork =
  & Pick<ExperienceTreasure, 'id' | 'name' | 'treasure_type' | 'artists' | 'attributed_artists' | 'artists_curated' | 'made' | 'image_url' | 'image_credit' | 'image_shape' | 'wikipedia_url'>
  & Partial<Pick<ExperienceTreasure, 'found_at' | 'found_at_site' | 'from_site' | 'curated_fields' | 'pictured_copy'>>;

/** What a work says of itself: its makers, then when it was made (`madeWords`) and what it is. */
export const workLines = (work: WallWork): string[] =>
  [creatorsBrief(work.artists, work.attributed_artists, work.artists_curated), [madeWords(work.made), work.treasure_type].filter(Boolean).join(' · ')].filter((line): line is string => !!line);

/** What a copy of the work is called: a print's impression, a bronze's cast. */
const copyWord = (type: string): string => {
  if (/cast|bronze|sculpt|statue/i.test(type)) return 'cast';
  return /print|engraving|etching|woodcut|lithograph|mezzotint|aquatint|drypoint/i.test(type) ? 'impression' : 'copy';
};

/** That the picture is of another copy than the one in this museum (#1733), short for a tile or as a sentence; null where it is not. */
export function otherCopyWords(work: WallWork, length: 'short' | 'whole'): string | null {
  if (work.pictured_copy !== 'another') return null;
  const word = copyWord(work.treasure_type);
  return length === 'short' ? `Pictured: another ${word}` : `The picture shows another ${word} of this work, not the one in this museum.`;
}

export interface WorkProps<W extends WallWork = ExperienceTreasure> {
  work: W;
  seen: boolean;
  /** The traveller may say they saw it: signed in, and the work is one they may tick or already did (#2856). */
  canTick: boolean;
  /** A visit write of the traveller is on its way: seeing a work writes its venue's visit (#2120). */
  waits: boolean;
  /** `at` is what was pressed, for a question asked beside it. */
  onTick: (work: W, at: HTMLElement) => void;
  onOpen: (work: W) => void;
  /** The work pointed at, by the pointer or the keyboard; null once it is left. */
  onPoint?: (work: W | null) => void;
  /** A line under the work's words: which place shows it, on a wall of several places. */
  children?: ReactNode;
}

const Open = styled(ButtonBase)({ display: 'block', width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', borderRadius: 4 });
/** Under a tall picture a line is some ninety pixels long, so the words take more lines there and are cut only past these. */
const upTo = (lines: number) => ({ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden', overflowWrap: 'anywhere' } as const);

function WorkTick<W extends WallWork>({ work, seen, waits, onTick, onPicture = false }: Omit<WorkProps<W>, 'onOpen' | 'onPoint' | 'canTick' | 'children'> & { onPicture?: boolean }) {
  return (
    <Tooltip title={seen ? 'Seen' : 'I saw it'}>
      <ButtonBase
        aria-label={`I saw it: ${work.name}`}
        aria-pressed={seen}
        disabled={waits}
        onClick={event => onTick(work, event.currentTarget)}
        sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: '50%', '&:hover > span': { transform: 'scale(1.08)' } }}
      >
        <TickCircle visited={seen} onPhoto={onPicture} />
      </ButtonBase>
    </Tooltip>
  );
}

/** Its name, as the way into it, and the line under it. */
function WorkWords<W extends WallWork>({ work, onOpen, children }: Pick<WorkProps<W>, 'work' | 'onOpen' | 'children'>) {
  const otherCopy = otherCopyWords(work, 'short');
  return (
    <>
      <Open data-work={work.id} onClick={() => onOpen(work)}>
        <Box sx={{ fontWeight: 600, lineHeight: 1.25, ...upTo(3) }}>{work.name}</Box>
        {/* Two lines, but where a maker is held by attribution: cut short, "Jan van Eyck and Hubert van Eyck (…" loses the word (ADR-0320). */}
        {workLines(work).map(line => <Box key={line} sx={{ typography: 'caption', color: 'text.secondary', lineHeight: 1.35, ...(work.attributed_artists.length === 0 && upTo(2)) }} title={line}>{line}</Box>)}
        {otherCopy && <Box sx={{ typography: 'caption', color: 'text.secondary', lineHeight: 1.35, ...upTo(2) }}>{otherCopy}</Box>}
      </Open>
      <FindOriginLine content={work} />
      {children}
    </>
  );
}

/** Focus that a closing window hands back is nobody pointing: only the keyboard's own counts. */
const pointedBy = <W extends WallWork>(work: W, onPoint: WorkProps<W>['onPoint']): Pointed | undefined => onPoint && {
  onMouseEnter: () => onPoint(work),
  onMouseLeave: () => onPoint(null),
  onFocus: event => { if (event.target.matches(':focus-visible')) onPoint(work); },
  onBlur: () => onPoint(null),
};

/** A work by its picture. */
function WorkTileInner<W extends WallWork>({ work, height, canTick, onOpen, onPoint, children, ...tick }: WorkProps<W> & { height: number }) {
  return (
    <WallTile
      work={work}
      credit={work.image_credit}
      height={height}
      onOpen={() => onOpen(work)}
      pointed={pointedBy(work, onPoint)}
      corner={onPicture => canTick && <WorkTick work={work} onPicture={onPicture} {...tick} />}
    >
      <WorkWords work={work} onOpen={onOpen}>{children}</WorkWords>
    </WallTile>
  );
}
export const WorkTile = memo(WorkTileInner) as typeof WorkTileInner;

/** A work without a picture, by its name. */
function WorkRowInner<W extends WallWork>({ work, canTick, onOpen, onPoint, children, ...tick }: WorkProps<W>) {
  return (
    <Box {...pointedBy(work, onPoint)} sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 56, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ flex: 1, minWidth: 0 }}><WorkWords work={work} onOpen={onOpen}>{children}</WorkWords></Box>
      {canTick && <WorkTick work={work} {...tick} />}
    </Box>
  );
}
export const WorkRow = memo(WorkRowInner) as typeof WorkRowInner;
