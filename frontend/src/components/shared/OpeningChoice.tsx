/**
 * Whether a date is when a place was made or when it opened, as a curator
 * picks it from a pop-up list in the form of a dated fact (`PeriodDialog`,
 * #3355), in the words a reader sees (`startWord`): an institution was founded
 * or opened, a building built or opened, and rebuilt or reopened. Galleria
 * Borghese opened in 1902; the Eiffel Tower was built in 1889.
 */

import { MenuItem, TextField } from '@mui/material';
import { startWord, type StartOf } from '@tyr/shared/lifetime';

export function OpeningChoice({ of, again, value, onChange }: {
  of: StartOf; again: boolean; value: boolean; onChange: (opening: boolean) => void;
}) {
  return (
    <TextField
      select size="small" label="What happened then" value={value ? 'opened' : 'made'} sx={{ maxWidth: 220 }}
      onChange={(e) => onChange(e.target.value === 'opened')}
    >
      <MenuItem value="made">{startWord(of, { opening: false }, again)}</MenuItem>
      <MenuItem value="opened">{startWord(of, { opening: true }, again)}</MenuItem>
    </TextField>
  );
}
