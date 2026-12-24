/**
 * A work cast more than once, on its card (ADR-0232 decision 4, the #2652 mock
 * V2): *Maman* is a whole of its casts in Bilbao, Ottawa, London and Minato,
 * each a place of its own, and standing under any one is seeing the work. The
 * card says where it stands, never how many casts are left to reach.
 *
 * `CastGroupLine` is the line under the work's name, "Louise Bourgeois · stands
 * in 4 places", which a visitor who is not signed in reads too. `CastGroupHint`
 * is the line under the list of where it stands, which tells a traveller what
 * a tick on one cast means.
 */

import { Typography } from '@mui/material';
import { makersByRole } from '@tyr/shared/makers';
import type { ExperienceDetail } from '../../api/experiences';
import { creators } from '../../utils/creatorList';
import { standsInWords } from './visitWords';

interface CastGroupLineProps {
  /** The work as its own read answers it, for its first maker; undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'makers'> | undefined;
  /** How many places it stands in: its row's `leaf_count`. */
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
  const stands = standsInWords(places);
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
      {maker ? `${maker} · ${stands}` : stands.charAt(0).toUpperCase() + stands.slice(1)}
    </Typography>
  );
}

interface CastGroupHintProps {
  /** The traveller has seen the work, at any one cast. */
  seen: boolean;
  /** Whether a tick is offered at all: a visitor who is not signed in is told only what a cast is. */
  ticks: boolean;
}

/** What a tick on one cast means, under the list of where the work stands. */
export function CastGroupHint({ seen, ticks }: CastGroupHintProps) {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
      Seeing any one cast is seeing the work.{ticks && !seen ? ' Tick the one you stood under.' : ''}
    </Typography>
  );
}
