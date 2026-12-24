import { alpha, Box, ButtonBase, Tooltip, type Theme } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import type { ListedPlace } from '../../utils/personRows';
import { useAuth } from '../../hooks/useAuth';
import { useVisitedExperiences, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { PHOTO_SCRIM } from '../../theme/tokens';
import { endingOf } from './PlaceMarks';

interface PlaceTickProps {
  place: ListedPlace;
  /** The place's name as its row reads it out. */
  name: string;
  /** Told that a tick was given here, so the list can offer a date for it. */
  onTicked: (experienceId: number) => void;
  /** It stands on a photograph, whose colours are anything. */
  onPhoto?: boolean;
}

/**
 * The traveller's tick on a place of the list: a ring, or a green circle once they have been.
 * A place made of parts is ticked by them, on its page (#2120), so it shows a circle and no ring;
 * one gone before visits can be recorded shows neither.
 */
export function PlaceTick({ place, name, onTicked, onPhoto = false }: PlaceTickProps) {
  const { isAuthenticated } = useAuth();
  const { visitedStatusOf, markVisited, unmarkVisited } = useVisitedExperiences();
  const pending = useVisitWritePending();
  const visited = visitedStatusOf(place.id) === 'visited';
  if (!isAuthenticated || endingOf(place)?.tickable === false) return null;
  if (place.has_parts) {
    return visited
      ? <Box component="span" role="img" aria-label="Visited" title="Visited" sx={{ display: 'grid', p: '9px' }}><TickCircle visited onPhoto={onPhoto} /></Box>
      : null;
  }

  const toggle = () => {
    if (visited) { unmarkVisited(place.id); return; }
    onTicked(place.id);
    markVisited(place.id);
  };
  return <TickButton name={name} visited={visited} disabled={pending} onClick={toggle} onPhoto={onPhoto} />;
}

/** The ring or the green circle, as a button. */
export function TickButton({ name, visited, disabled, onClick, onPhoto = false }: {
  name: string; visited: boolean; disabled?: boolean; onClick: () => void; onPhoto?: boolean;
}) {
  return (
    <Tooltip title={visited ? 'Been here' : 'I was here'}>
      <ButtonBase
        aria-label={`I was here: ${name}`}
        aria-pressed={visited}
        disabled={disabled}
        onClick={onClick}
        sx={{ flexShrink: 0, width: 44, height: 44, borderRadius: '50%', '&:hover > span': { transform: 'scale(1.08)' } }}
      >
        <TickCircle visited={visited} onPhoto={onPhoto} />
      </ButtonBase>
    </Tooltip>
  );
}

/** Over 3:1 on the page in either theme (WCAG 1.4.11), and light enough for twenty in a column. */
const EMPTY_RING = ({ palette }: Theme) => alpha(palette.text.primary, 0.55);

export function TickCircle({ visited, onPhoto }: { visited: boolean; onPhoto: boolean }) {
  const { bgcolor, borderColor } = visited
    ? { bgcolor: 'success.main', borderColor: onPhoto ? 'common.white' : 'success.main' }
    : { bgcolor: onPhoto ? PHOTO_SCRIM : 'transparent', borderColor: onPhoto ? 'common.white' : EMPTY_RING };
  return (
    <Box
      component="span"
      sx={{
        display: 'grid', placeItems: 'center', boxSizing: 'border-box', width: 26, height: 26, borderRadius: '50%', border: onPhoto ? '2px solid' : '1.5px solid', bgcolor, borderColor, color: 'success.contrastText',
        transition: 'transform 120ms', '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
      }}
    >
      {visited && <CheckIcon sx={{ fontSize: 18 }} />}
    </Box>
  );
}
