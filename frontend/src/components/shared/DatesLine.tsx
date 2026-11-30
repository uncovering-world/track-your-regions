/**
 * A card's dates line (#2649, mock V2): when the place was built, rebuilt and
 * destroyed, what it was used for until when, and when it opened and closed as
 * what its kind holds — "Built in 1883. Destroyed on 5 December 1931. Rebuilt
 * on 19 August 2000." In small type after the kind chips and before the
 * description; nothing where the place holds no period (`datesLine`).
 */

import { Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { datesLine } from './noLongerWords';

interface DatesLineProps {
  /** The place as its own read answers it, or undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'time' | 'kinds'> | undefined;
  mb?: number;
}

export function DatesLine({ details, mb = 1.5 }: DatesLineProps) {
  if (!details) return null;
  const line = datesLine(details.time, new Map(details.kinds.map(kind => [kind.kind_id, kind.kind_name])));
  if (line === null) return null;
  return (
    <Typography variant="caption" color="text.secondary" component="p" sx={{ mb, mt: 0 }}>
      {line}
    </Typography>
  );
}
