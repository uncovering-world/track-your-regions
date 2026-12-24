import { Chip } from '@mui/material';

/** The word New on a place that came since the traveller's last look, the same on every surface. */
export function NewChip() {
  return (
    <Chip
      label="New"
      size="small"
      sx={{
        height: 20,
        flexShrink: 0,
        borderRadius: '3px',
        bgcolor: 'fresh.tint',
        color: 'fresh.main',
        fontSize: '0.8125rem',
        fontWeight: 700,
        '& .MuiChip-label': { px: 0.75 },
      }}
    />
  );
}
