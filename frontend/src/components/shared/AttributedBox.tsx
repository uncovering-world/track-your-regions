/**
 * Whether a maker is held by attribution (ADR-0320), as a curator sets it on
 * each row of a work's makers (`MakerList`) and of a place's (`MakersField`):
 * the Ghent Altarpiece is Jan van Eyck's for certain, and Hubert van Eyck's by
 * attribution.
 */

import { Checkbox, FormControlLabel, Tooltip, Typography } from '@mui/material';

export function AttributedBox({ checked, onChange, whom, disabled = false }: {
  checked: boolean;
  onChange: (attributed: boolean) => void;
  /** Whom the box is about, which a screen reader hears before its word: "Hubert van Eyck". */
  whom: string;
  disabled?: boolean;
}) {
  return (
    <Tooltip title="The maker is named by attribution, not for certain" describeChild>
      <FormControlLabel
        sx={{ m: 0, whiteSpace: 'nowrap' }}
        disabled={disabled}
        control={(
          <Checkbox
            size="small"
            sx={{ p: 0.5 }}
            checked={checked}
            onChange={event => onChange(event.target.checked)}
            slotProps={{ input: { 'aria-label': `${whom}: attributed` } }}
          />
        )}
        label={<Typography variant="caption" color="text.secondary">Attributed</Typography>}
      />
    </Tooltip>
  );
}
