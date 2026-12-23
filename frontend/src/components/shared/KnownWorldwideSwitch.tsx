/**
 * Leaves only the places of people known worldwide in a list of Famous people's
 * places (#3361), since a traveller who is not from a city knows few of its own
 * people. Unticked it shows everybody, which is how a list opens.
 *
 * A checkbox and not a chip among the types: a list has one type at a time, and
 * this holds beside any of them. It stands above their chips, whose counts
 * follow it. Drawn only where it changes something (`worldwideCount`).
 */

import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material';

export function KnownWorldwideSwitch({ count, checked, onChange }: {
  /** How many of the list's places are of people known worldwide; null where none is, or every one. */
  count: number | null;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  if (count === null) return null;
  return (
    <Box sx={{ width: '100%' }}>
      <FormControlLabel
        control={<Checkbox size="small" checked={checked} onChange={(_event, now) => onChange(now)} sx={{ p: 0.5 }} />}
        label={<Typography variant="body2">Only places of people known worldwide ({count})</Typography>}
        sx={{ ml: -0.5, mr: 0 }}
      />
    </Box>
  );
}
