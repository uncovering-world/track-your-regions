import { Box, Typography } from '@mui/material';

/**
 * Says that a list was cut (#3410): a region's list is read up to
 * `WHOLE_REGION_LIMIT` places in name order, and one that ends early without a
 * word reads as the catalogue lacking whatever sorts past the cut. Draws
 * nothing under a whole list.
 */
export function CutListLine({ shown, total }: { shown: number; total: number }) {
  if (shown === 0 || total <= shown) return null;
  return (
    <Box sx={{ px: 1.5, py: 0.5, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {`This list ends at ${shown.toLocaleString()} of ${total.toLocaleString()} places, in name order. Choose a smaller region to see the rest.`}
      </Typography>
    </Box>
  );
}
