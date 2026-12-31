/**
 * A work cast more than once, on its card (ADR-0232 decision 4, the #2652 mock
 * V2): *Maman* is a whole of its casts in Bilbao, Ottawa, London and Minato,
 * each a place of its own, and standing under any one is seeing the work. The
 * card says where it stands, never how many casts are left to reach.
 *
 * `CastGroupLine` is the line under the work's name, "Louise Bourgeois · stands
 * in 4 places", which a visitor who is not signed in reads too. What stands on
 * the list of its casts is in `CastRows.tsx`. `OtherCastsLine` says the same from
 * the museum's side.
 */

import { Typography } from '@mui/material';
import { makersByRole } from '@tyr/shared/makers';
import type { ExperienceDetail } from '../../api/experiences';
import { creators } from '../../utils/creatorList';
import { standsInWords } from './visitWords';

interface CastGroupLineProps {
  /** The work as its own read answers it, for its first maker; undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'makers' | 'cast_museums'> | undefined;
  /** How many pins it has: its row's `leaf_count`. The museums that hold a cast are counted with them. */
  places: number | null;
}

/**
 * "Louise Bourgeois · stands in 4 places": the work's maker, then how many
 * places it stands in; "Stands in 4 places" where no maker is known.
 */
export function CastGroupLine({ details, places }: CastGroupLineProps) {
  if (places == null) return null;
  const first = makersByRole(details?.makers ?? [])[0]?.makers[0];
  const maker = first && creators([first.label], first.attributed ? [first.label] : []);
  const stands = standsInWords(places + (details?.cast_museums?.length ?? 0));
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
      {maker ? `${maker} · ${stands}` : stands.charAt(0).toUpperCase() + stands.slice(1)}
    </Typography>
  );
}
