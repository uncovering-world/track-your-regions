import { Box, Button, Typography } from '@mui/material';
import { useShownPerson } from '../hooks/useShownPerson';
import { mapOverlaySurface } from '../theme/mapOverlay';
import { SHOW_ALL, shownWords } from './ExperienceList/ListScope';

/**
 * Over the map, whose places it shows together and the way back to all of them: for where the list,
 * which says the same over its rows, is out of sight behind a lowered sheet or an open place.
 */
export function ShownPersonNote() {
  const { shown, end } = useShownPerson();
  if (!shown) return null;
  return (
    <Box
      sx={{
        position: 'absolute', top: 10, left: 10, zIndex: 1, maxWidth: 'calc(100% - 72px)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.5,
        px: 1.5, py: 0.5, bgcolor: mapOverlaySurface(0.98), border: 1, borderColor: 'divider', borderRadius: 1, boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
      }}
    >
      <Typography variant="body2">{shownWords({ name: shown.name, places: shown.placeIds.size })}</Typography>
      <Button size="small" variant="outlined" onClick={(event) => {
        // The button goes with what it ends, so the keyboard is left on the map.
        event.currentTarget.closest('[data-map-area]')?.querySelector('canvas')?.focus({ preventScroll: true });
        end();
      }}>{SHOW_ALL}</Button>
    </Box>
  );
}
