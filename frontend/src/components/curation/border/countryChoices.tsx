/**
 * What the border card (`BorderCountriesCard`) and the curate dialog's
 * Countries field (`PlaceCountriesField`) both say of a country a place may be
 * set to (#2135): where its pin is, the region a chosen country puts it in,
 * the menu of a country's regions near its pin, and what Save records.
 */

import { MenuItem, Stack, TextField, Typography } from '@mui/material';
import type { BorderQuestion, BorderQuestionChoicesItem } from '../../../api/curation';
import { distanceLabel } from '../../../utils/moveDescription';

/** A country a place may be set to, with the regions it would stand in, nearest first. */
export type Choice = BorderQuestionChoicesItem;
type Leaf = Choice['leaves'][number];

/** Names as a sentence lists them: "Italy", "Lebanon and Israel", "Italy, Switzerland and France". */
export function listed(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Where its pin is, as a sentence names it: "Italy", "the Caspian Sea"; null where it is in no region. */
export function pinPlace(pin: BorderQuestion['pin']): string | null {
  if (!pin) return null;
  if (pin.country) return pin.country.name;
  return /\b(Sea|Ocean|Gulf|Bay)$/.test(pin.name) ? `the ${pin.name}` : pin.name;
}

/** A chosen country whose region the curator picks: it has several near its pin, and its pin is in none of them. */
export const asksRegion = (choice: Choice) => !choice.pinned && choice.leaves.length > 1;

/** The region a chosen country puts it in: its pin's, the one picked, or the nearest. */
export function regionOf(choice: Choice, picked: Record<number, number>): Leaf | undefined {
  return choice.leaves.find(leaf => leaf.id === picked[choice.country.id]) ?? choice.leaves[0];
}

/** "Italy and Switzerland", "Israel, in HaZafon": what Save records. */
export function savedWords(chosen: readonly Choice[], picked: Record<number, number>): string {
  return listed(chosen.map(choice => (asksRegion(choice) ? `${choice.country.name}, in ${regionOf(choice, picked)?.name}` : choice.country.name)));
}

/** A chosen country's regions near its pin, to pick the one it stands in. */
export function RegionPick({ choice, value, onChange, disabled }: {
  choice: Choice; value: number | undefined; onChange: (id: number) => void; disabled: boolean;
}) {
  const label = `${choice.country.name}’s region`;
  return (
    <Stack spacing={0.75}>
      <TextField
        select size="small" label={label} value={value ?? ''} disabled={disabled} sx={{ maxWidth: 360 }}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {choice.leaves.map(leaf => (
          <MenuItem key={leaf.id} value={leaf.id}>{leaf.name} · {distanceLabel(leaf.metres)} from its pin</MenuItem>
        ))}
      </TextField>
      <Typography variant="body2" color="text.secondary">
        Choose which of {choice.country.name}’s regions near its pin it stands in.
      </Typography>
    </Stack>
  );
}
