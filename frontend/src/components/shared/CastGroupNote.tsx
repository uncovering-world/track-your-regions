/**
 * A work cast more than once, on its card (ADR-0232 decision 4, the #2652 mock
 * V2): *Maman* is a whole of its casts in Bilbao, Ottawa, London and Minato,
 * each a place of its own, and standing under any one is seeing the work. The
 * card says where it stands, never how many casts are left to reach.
 *
 * `CastGroupLine` is the line under the work's name, "Louise Bourgeois · stands
 * in 4 places", which a visitor who is not signed in reads too. `CastGroupHint`
 * is the line under the list of where it stands, which tells a traveller what
 * a tick on one cast means. `CastMuseumRow` is a museum on that list that holds a
 * cast among its works, which has no pin here and is ticked at the museum
 * (ADR-0355). `OtherCastsLine` says the same from the museum's side.
 */

import { ListItem, ListItemIcon, ListItemText, Typography } from '@mui/material';
import MuseumIcon from '@mui/icons-material/Museum';
import { makersByRole } from '@tyr/shared/makers';
import type { ExperienceDetail, LinkedPlace } from '../../api/experiences';
import { creators } from '../../utils/creatorList';
import { PlaceLink } from './PlaceLink';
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

/** A museum that holds a cast of the work, on the list of where it stands. */
export function CastMuseumRow({ museum }: { museum: LinkedPlace }) {
  return (
    <ListItem divider sx={{ py: 0.5, px: 1.5 }}>
      <ListItemIcon sx={{ minWidth: 28 }}><MuseumIcon fontSize="small" color="action" /></ListItemIcon>
      <ListItemText
        primary={<PlaceLink place={museum} />}
        secondary="Among this museum's works"
        slotProps={{ primary: { variant: 'body2' }, secondary: { variant: 'caption' } }}
      />
    </ListItem>
  );
}
