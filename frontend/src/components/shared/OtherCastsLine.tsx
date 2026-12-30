/**
 * "One of 5 casts" on a museum's work (ADR-0355), from the work's tile and its
 * dialog. It has a file of its own because the works' screens draw it and the
 * rest of `CastGroupNote.tsx` is drawn on an open place alone.
 */

import { Typography } from '@mui/material';
import type { ExperienceTreasure } from '../../api/experiences';
import { PlaceLink } from './PlaceLink';
import { otherCastsWords } from './visitWords';

/** That a museum's work is one of several casts, a way to the work's own card, and where the others stand. */
export function OtherCastsLine({ content, whole = false }: {
  content: Partial<Pick<ExperienceTreasure, 'other_casts'>>;
  /** Name where the others stand, on the work's own dialog; a tile says only how many casts there are. */
  whole?: boolean;
}) {
  const casts = content.other_casts;
  if (!casts || casts.stands_at.length === 0) return null;
  return (
    <Typography variant="caption" color="text.secondary" display="block">
      <PlaceLink place={casts.work}>One of {casts.stands_at.length + 1} casts</PlaceLink>
      {whole && <>. {otherCastsWords(casts.stands_at)}</>}
    </Typography>
  );
}
