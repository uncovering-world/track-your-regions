import { memo } from 'react';
import { Box, ButtonBase, Tooltip, styled } from '@mui/material';
import type { ExperienceTreasure } from '../../api/experiences';
import { creatorsBrief } from '../../utils/creatorList';
import { FindOriginLine } from '../shared/FindOriginLine';
import { madeWords } from '../shared/periodWords';
import { WallTile } from '../shared/PictureWall';
import { TickCircle } from './PlaceTick';

/** What a work says of itself: its makers, then when it was made (`madeWords`) and what it is. */
export const workLines = (work: ExperienceTreasure): string[] =>
  [creatorsBrief(work.artists, work.attributed_artists, work.artists_curated), [madeWords(work.made), work.treasure_type].filter(Boolean).join(' · ')].filter((line): line is string => !!line);

export interface WorkProps {
  work: ExperienceTreasure;
  seen: boolean;
  /** The traveller may say they saw it: signed in, and the work is one they may tick or already did (#2856). */
  canTick: boolean;
  /** A visit write of the traveller is on its way: seeing a work writes its venue's visit (#2120). */
  waits: boolean;
  onTick: (work: ExperienceTreasure) => void;
  onOpen: (work: ExperienceTreasure) => void;
}

const Open = styled(ButtonBase)({ display: 'block', width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', borderRadius: 4 });
const TWO_LINES = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' } as const;
const ONE_LINE = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;

function WorkTick({ work, seen, waits, onTick, onPicture = false }: Omit<WorkProps, 'onOpen' | 'canTick'> & { onPicture?: boolean }) {
  return (
    <Tooltip title={seen ? 'Seen' : 'I saw it'}>
      <ButtonBase
        aria-label={`I saw it: ${work.name}`}
        aria-pressed={seen}
        disabled={waits}
        onClick={() => onTick(work)}
        sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: '50%', '&:hover > span': { transform: 'scale(1.08)' } }}
      >
        <TickCircle visited={seen} onPhoto={onPicture} />
      </ButtonBase>
    </Tooltip>
  );
}

/** Its name, as the way into it, and the line under it. */
function WorkWords({ work, onOpen }: Pick<WorkProps, 'work' | 'onOpen'>) {
  return (
    <>
      <Open data-work={work.id} onClick={() => onOpen(work)}>
        <Box sx={{ fontWeight: 600, lineHeight: 1.25, ...TWO_LINES }}>{work.name}</Box>
        {/* One line, but where a maker is held by attribution: cut short, "Jan van Eyck and Hubert van Eyck (…" loses the word (ADR-0320). */}
        {workLines(work).map(line => <Box key={line} sx={{ typography: 'caption', color: 'text.secondary', lineHeight: 1.35, ...(work.attributed_artists.length === 0 && ONE_LINE) }} title={line}>{line}</Box>)}
      </Open>
      <FindOriginLine content={work} />
    </>
  );
}

/** A work by its picture. */
export const WorkTile = memo(function WorkTile({ work, height, canTick, onOpen, ...tick }: WorkProps & { height: number }) {
  return (
    <WallTile
      work={work}
      credit={work.image_credit}
      height={height}
      onOpen={() => onOpen(work)}
      corner={onPicture => canTick && <WorkTick work={work} onPicture={onPicture} {...tick} />}
    >
      <WorkWords work={work} onOpen={onOpen} />
    </WallTile>
  );
});

/** A work without a picture, by its name. */
export const WorkRow = memo(function WorkRow({ work, canTick, onOpen, ...tick }: WorkProps) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 56, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ flex: 1, minWidth: 0 }}><WorkWords work={work} onOpen={onOpen} /></Box>
      {canTick && <WorkTick work={work} {...tick} />}
    </Box>
  );
});
