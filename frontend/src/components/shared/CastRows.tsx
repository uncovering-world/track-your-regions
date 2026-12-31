import { ListItem, ListItemIcon, ListItemText, Typography } from '@mui/material';
import MuseumIcon from '@mui/icons-material/Museum';
import type { LinkedPlace } from '../../api/experiences';
import { PlaceLink } from './PlaceLink';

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

/** A museum that holds a cast of the work, on the list of where it stands: it has no pin here and is ticked at the museum (ADR-0355). */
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
