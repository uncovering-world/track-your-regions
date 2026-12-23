/**
 * How a standing ended, as a curator picks it from a pop-up list (#2649): on
 * the form of a dated fact (`PeriodDialog`) and on the review page's *gone*
 * answers. A place was destroyed, demolished, removed or collapsed; its time in
 * one kind may also have closed, as the Rodin Gallery closed as a museum in
 * 2016 (#3093).
 */

import { MenuItem, TextField } from '@mui/material';
import { MEMBERSHIP_ENDING, PLACE_ENDINGS, ENDING_WORDS, type PlaceEnding } from '@tyr/shared/lifetime';

/** How a place's standing may end, in the order the list offers them; a kind's closing is not among them. */
export type PlaceEndingChoice = Exclude<PlaceEnding, 'closed'>;

export const PLACE_ENDING_CHOICES = PLACE_ENDINGS.filter((ending): ending is PlaceEndingChoice => ending !== MEMBERSHIP_ENDING);
/** How a kind's standing may end: as a place's, or closed. */
export const KIND_ENDING_CHOICES: readonly PlaceEnding[] = [MEMBERSHIP_ENDING, ...PLACE_ENDING_CHOICES];

/** The "How it ended" pop-up list: the place's endings (`choices`, a kind's where it is a kind's end), and none known (''). */
export function EndingChoice<E extends PlaceEnding = PlaceEndingChoice>({ value, onChange, choices }: {
  value: E | ''; onChange: (ending: E | '') => void; choices?: readonly E[];
}) {
  return (
    <TextField
      select size="small" label="How it ended" value={value} sx={{ maxWidth: 220 }}
      onChange={(e) => onChange(e.target.value as E | '')}
    >
      {(choices ?? (PLACE_ENDING_CHOICES as readonly PlaceEnding[] as readonly E[])).map((ending) => <MenuItem key={ending} value={ending}>{ENDING_WORDS[ending]}</MenuItem>)}
      <MenuItem value="">Not known</MenuItem>
    </TextField>
  );
}
