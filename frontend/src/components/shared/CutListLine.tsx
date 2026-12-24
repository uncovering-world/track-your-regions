import { Box, Typography } from '@mui/material';
import { ReadFailedNote } from './ReadFailedNote';

function wayToTheRest(zoomReads: boolean, kindChosen: boolean): string {
  if (zoomReads) return kindChosen ? 'Zoom in' : 'Zoom in or choose one kind';
  return kindChosen ? 'Choose a smaller region' : 'Choose one kind or a smaller region';
}

/**
 * Says that a list was cut (#3410): a region's list is read up to
 * `WHOLE_REGION_LIMIT` places, the best known of each kind first, and one that
 * ends early without a word reads as the catalogue lacking the rest. Draws
 * nothing under a whole list.
 */
export function CutListLine({ shown, total, zoomReads = false, kindChosen = false, retry = null }: {
  shown: number;
  total: number;
  /** The map reads the rest as it comes nearer (#3658). */
  zoomReads?: boolean;
  /** The list is of one kind already. */
  kindChosen?: boolean;
  /** The rest of the kind chosen did not load; this asks for it again. */
  retry?: (() => void) | null;
}) {
  if (shown === 0 || total <= shown) return null;
  if (retry) {
    return <ReadFailedNote onRetry={retry} sx={{ mx: { xs: 2, sm: 3 }, mt: 1.5 }}>Only the best known places of this kind are here. The rest did not load.</ReadFailedNote>;
  }
  return (
    <Box sx={{ px: { xs: 2, sm: 3 }, pt: 1.5, flexShrink: 0 }}>
      <Typography variant="body2" color="text.secondary">
        {`These are the best known ${shown.toLocaleString()} of ${total.toLocaleString()} places. ${wayToTheRest(zoomReads, kindChosen)} to see the rest.`}
      </Typography>
    </Box>
  );
}
