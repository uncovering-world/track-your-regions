import { Box, Typography } from '@mui/material';

/**
 * Says that a list was cut (#3410): a region's list is read up to
 * `WHOLE_REGION_LIMIT` places, the best known of each kind first, and one that
 * ends early without a word reads as the catalogue lacking the rest. Draws
 * nothing under a whole list.
 */
export function CutListLine({ shown, total }: { shown: number; total: number }) {
  if (shown === 0 || total <= shown) return null;
  return (
    <Box sx={{ px: 1.5, py: 0.5, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {`These are the best known ${shown.toLocaleString()} of ${total.toLocaleString()} places. Choose a smaller region to see the rest.`}
      </Typography>
    </Box>
  );
}
