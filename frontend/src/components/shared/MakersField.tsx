/**
 * Who made a place, as a curator corrects it (#2651, mock C1): one row per
 * maker, the name, the role from a menu, whether the maker is held by
 * attribution (ADR-0320) and a button that takes the row off, then "+ Add a
 * maker". Each role in the menu shows its one-line hint under
 * its name, the same line the card shows on hover (`MakersList`), so a
 * curator choosing between "Made by" and "Cast by" reads what each means.
 *
 * The Thinker is read from Wikidata as made by Auguste Rodin and by the
 * Fonderie Hébrard; the curator sets the foundry's role to *Cast by*. The
 * Statue of Liberty is read as made by Bartholdi, Eiffel and Hunt; the curator
 * makes Eiffel its engineer and Hunt its architect.
 *
 * A name is typed by hand. A row carries a Wikidata item only while its name
 * is one the place holds with an item: a name typed over it is somebody the
 * curator named, and carries none, and typing the held name back gives the
 * item back, so the list is not changed by a slip. The list is the field's value, held by the
 * dialog's form (`useEditForm`), which sends it whole; a row left without a
 * name is not sent (`tidyMakers`).
 *
 * On a phone the name takes a line of its own, with the role, the box and the
 * remove button under it: beside a role menu, "Fonderie Hébrard" would show as
 * "Fonderi".
 */

import { Box, Button, IconButton, MenuItem, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import { MAKER_ROLES, MAKER_ROLE_WORDS, MAX_MAKERS, MAX_MAKER_NAME_LENGTH, isMakerRole } from '@tyr/shared/makers';
import { tidyLabel } from '@tyr/shared/labels';
import { AttributedBox } from './AttributedBox';
import type { EditExperienceBodyMakersItem } from '../../api/curation';
import type { PlaceMaker } from '../../api/experiences';

/** One maker as the edit sends it: its name, its role, the Wikidata item it was read from where it still names it, and whether by attribution. */
export type MakerValue = EditExperienceBodyMakersItem;

/** The mark as the edit sends it: present on a maker held by attribution alone. */
const markOf = (attributed: boolean | undefined): Pick<MakerValue, 'attributed'> => (attributed ? { attributed: true } : {});

/** The makers as the detail read serves them, in the shape the edit sends. */
export function makerValues(read: readonly PlaceMaker[] | undefined): MakerValue[] {
  return (read ?? []).map(maker => ({
    ...(maker.qid ? { item: maker.qid } : {}), label: maker.label, role: maker.role, ...markOf(maker.attributed),
  }));
}

/** The list as it is sent and compared: each name tidied as the server stores it, a row with no name left out. */
export function tidyMakers(makers: MakerValue[]): MakerValue[] {
  return makers.map(maker => ({ ...maker, label: tidyLabel(maker.label) })).filter(maker => maker.label !== '');
}

export function MakersField({ makers, read, onChange, error, disabled = false }: {
  makers: readonly MakerValue[];
  /** The list as the place holds it, which the names typed are matched against for their items. */
  read: readonly MakerValue[];
  onChange: (makers: MakerValue[]) => void;
  /** The server's refusal of the list, shown under it. */
  error?: string;
  disabled?: boolean;
}) {
  const change = (index: number, next: MakerValue) => onChange(makers.map((maker, i) => (i === index ? next : maker)));
  // A name is matched against the list as held, not against the row as it stands: typing a read name back gives its item back.
  const rename = (index: number, label: string) => {
    const { role, attributed } = makers[index];
    const item = read.find(maker => maker.item !== undefined && tidyLabel(maker.label) === tidyLabel(label))?.item;
    change(index, { ...(item !== undefined ? { item } : {}), label, role, ...markOf(attributed) });
  };

  return (
    <Box>
      <Typography variant="body2" sx={{ mb: 0.5 }}>Makers</Typography>
      {makers.length === 0 && (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>No maker named</Typography>
      )}
      {makers.map((maker, index) => (
        <Box
          key={index}
          sx={{
            display: 'grid', gap: 1, mb: { xs: 2, sm: 1 }, alignItems: 'center',
            gridTemplateColumns: { xs: 'minmax(0, 1fr) auto auto', sm: 'minmax(0, 1fr) minmax(7.5rem, 10rem) auto auto' },
          }}
        >
          <TextField
            value={maker.label}
            onChange={event => rename(index, event.target.value)}
            placeholder="Name"
            size="small"
            disabled={disabled}
            sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }}
            slotProps={{ htmlInput: { maxLength: MAX_MAKER_NAME_LENGTH, 'aria-label': `Maker ${index + 1}: name` } }}
          />
          <TextField
            select
            value={maker.role}
            onChange={event => {
              const role = event.target.value;
              if (isMakerRole(role)) change(index, { ...maker, role });
            }}
            size="small"
            disabled={disabled}
            slotProps={{
              htmlInput: { 'aria-label': `Maker ${index + 1}: role` },
              select: {
                renderValue: value => (isMakerRole(value) ? MAKER_ROLE_WORDS[value].name : ''),
                MenuProps: { slotProps: { paper: { sx: { maxWidth: 360 } } } },
              },
            }}
          >
            {MAKER_ROLES.map(role => (
              <MenuItem key={role} value={role} sx={{ display: 'block', whiteSpace: 'normal', py: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>{MAKER_ROLE_WORDS[role].name}</Typography>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ m: 0 }}>
                  {MAKER_ROLE_WORDS[role].hint}
                </Typography>
              </MenuItem>
            ))}
          </TextField>
          <AttributedBox
            checked={maker.attributed === true}
            onChange={doubted => change(index, { ...(maker.item ? { item: maker.item } : {}), label: maker.label, role: maker.role, ...markOf(doubted) })}
            whom={maker.label || `Maker ${index + 1}`}
            disabled={disabled}
          />
          <IconButton
            size="small"
            aria-label={`Remove ${maker.label || 'this maker'}`}
            onClick={() => onChange(makers.filter((_maker, i) => i !== index))}
            disabled={disabled}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      ))}
      {error && (
        <Typography variant="caption" color="error" component="p" sx={{ mb: 1 }}>{error}</Typography>
      )}
      <Button
        size="small"
        startIcon={<AddIcon />}
        onClick={() => onChange([...makers, { label: '', role: 'creator' }])}
        disabled={disabled || makers.length >= MAX_MAKERS}
      >
        Add a maker
      </Button>
    </Box>
  );
}
