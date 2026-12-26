import { Box, Typography } from '@mui/material';

/**
 * Says that a list was cut (#3410): a region's list is read up to
 * `WHOLE_REGION_LIMIT` places, the best known of each kind first, and one that
 * ends early without a word reads as the catalogue lacking the rest. Draws
 * nothing under a whole list.
 */
export function CutListLine({ shown, total, zoomReads = false }: {
  shown: number;
  total: number;
  /** The map reads the rest as it comes nearer (#3658). */
  zoomReads?: boolean;
}) {
  if (shown === 0 || total <= shown) return null;
  return (
    <Box sx={{ px: { xs: 2, sm: 3 }, pt: 1.5, flexShrink: 0 }}>
      <Typography variant="body2" color="text.secondary">
        {`These are the best known ${shown.toLocaleString()} of ${total.toLocaleString()} places. ${zoomReads ? 'Zoom in or choose a smaller region' : 'Choose a smaller region'} to see the rest.`}
      </Typography>
    </Box>
  );
}
