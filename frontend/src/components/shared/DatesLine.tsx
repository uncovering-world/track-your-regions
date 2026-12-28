/**
 * A card's dates line (#2649, mock V2): when the place was built, rebuilt and
 * destroyed, what it was used as since visits are recorded, and when it
 * opened and closed as what its kind holds — "Built in 1883. Destroyed on 5
 * December 1931. Rebuilt on 19 August 2000." In small type after the kind
 * chips and before the description; nothing where the place holds no period
 * (`datesLineParts`). The use in force on the date the lists are read as of
 * is marked (#3133): Hagia Sophia's museum 1935–2020 as of 1950.
 */

import { Fragment } from 'react';
import { Box, Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { datesLineParts } from './noLongerWords';
import { usePastYear } from './pastYear';

interface DatesLineProps {
  /** The place as its own read answers it, or undefined while that read is on its way. */
  details: (Pick<ExperienceDetail, 'time'> & { kinds: readonly { kind_id: number; kind_name: string }[] }) | undefined;
  mb?: number;
}

export function DatesLine({ details, mb = 1.5 }: DatesLineProps) {
  const year = usePastYear();
  if (!details) return null;
  const parts = datesLineParts(details.time, new Map(details.kinds.map(kind => [kind.kind_id, kind.kind_name])), year);
  if (parts === null) return null;
  return (
    <Typography variant="caption" color="text.secondary" component="p" sx={{ mb, mt: 0 }}>
      {parts.map((part, index) => (
        // The sentences are fixed for one render: their place is their identity.
        <Fragment key={index}>
          {index > 0 && ' '}
          {part.inForce
            ? <Box component="em" sx={{ fontStyle: 'normal', fontWeight: 600, color: 'text.primary' }}>{part.text}</Box>
            : part.text}
        </Fragment>
      ))}
    </Typography>
  );
}
