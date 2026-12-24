import { Button } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { useNavigation } from '../hooks/useNavigation';
import { useVisitedRegions } from '../hooks/useVisitedRegions';
import type { Region } from '../types';

/** The traveller's own tick on the region they have open, where the region takes one (ADR-0219 decision 3). */
export function RegionVisitButton({ region }: { region: Region }) {
  const { selectedWorldView, isCustomWorldView } = useNavigation();
  const { isVisited, toggleVisited, canToggle } = useVisitedRegions(isCustomWorldView ? selectedWorldView?.id : undefined);
  const visited = isVisited(region.id);
  if (!canToggle || !(visited || region.tickable)) return null;
  return (
    <Button
      variant="contained"
      color={visited ? 'success' : 'primary'}
      aria-pressed={visited}
      startIcon={visited ? <CheckIcon /> : null}
      onClick={() => toggleVisited(region.id)}
      sx={{ flexShrink: 0 }}
    >
      {visited ? 'Been here' : 'I was here'}
    </Button>
  );
}
