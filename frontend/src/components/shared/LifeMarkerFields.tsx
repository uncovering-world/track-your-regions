/**
 * What a famous person's marker says, as a curator corrects it (ADR-0279
 * decision 6): what each person did at the place, and the inscription.
 *
 * The run reads the acts off the inscription and is wrong now and then: it
 * reads Giacomo Leopardi's marker in Naples as a home, and he died there. The
 * curator ticks what the stone says, and under the boxes stands the line a
 * visitor will read. An act belongs to its subject on *Commemorates*, so it is
 * sent with that list and the list is then the curator's.
 *
 * OpenStreetMap keeps the first 255 characters of an inscription, so Hans
 * Christian Andersen's in Vienna stops inside his name. The curator types the
 * rest from a photo of the marker.
 */

import { Box, Checkbox, FormControl, FormControlLabel, FormGroup, FormLabel, TextField, Typography } from '@mui/material';
import { LIFE_ACTS, LIFE_MARKERS_SOURCE_ID, type LifeAct } from '@tyr/shared/commemorates';
import type { ExperienceDetail } from '../../api/experiences';
import type { FieldProps } from '../../hooks/useEditForm';
import type { CommemoratedSubjectValue } from './CommemoratesField';
import { lifeLine } from './lifeWords';

const ACT_LABELS: Record<LifeAct, string> = {
  born: 'Was born', lived: 'Lived', studied: 'Studied', worked: 'Worked', died: 'Died',
};

/** Whether the place is a marker of a famous person's life: the marker source holds it, or its card already says what one does. */
export function marksALife(
  kinds: readonly { source_id: number }[] | undefined, details: Pick<ExperienceDetail, 'commemorates' | 'metadata'> | undefined,
): boolean {
  return !!kinds?.some(kind => kind.source_id === LIFE_MARKERS_SOURCE_ID)
    || !!details?.commemorates?.some(subject => subject.acts)
    || typeof details?.metadata?.inscription === 'string';
}

/**
 * A marker's list as the curator leaves it: a person they add is one whose life
 * it marks, with nothing ticked yet, never one it commemorates.
 */
export function withLives(before: readonly CommemoratedSubjectValue[], after: readonly CommemoratedSubjectValue[]): CommemoratedSubjectValue[] {
  const listed = new Set(before.map(subject => subject.item));
  return after.map(subject => (listed.has(subject.item) || subject.acts ? subject : { ...subject, acts: [], near: false }));
}

/** One person's acts, ticked, with the line they make. */
function LifeActs({ subject, onChange, disabled }: {
  subject: CommemoratedSubjectValue;
  onChange: (subject: CommemoratedSubjectValue) => void;
  disabled: boolean;
}) {
  const acts = subject.acts ?? [];
  const near = subject.near === true;
  const set = (next: LifeAct[], nextNear: boolean) => onChange({ ...subject, acts: next, near: nextNear && next.length > 0 });
  // In the order of a life, so ticking a box and unticking it again is no change.
  const toggle = (act: LifeAct, on: boolean) => set(LIFE_ACTS.filter(one => (one === act ? on : acts.includes(one))), near);
  return (
    <FormControl component="fieldset" disabled={disabled} variant="standard">
      <FormLabel component="legend" sx={{ typography: 'body2', color: 'text.primary' }}>What {subject.label} did here</FormLabel>
      <FormGroup row>
        {LIFE_ACTS.map(act => (
          <FormControlLabel
            key={act}
            label={ACT_LABELS[act]}
            control={<Checkbox size="small" checked={acts.includes(act)} onChange={(_event, on) => toggle(act, on)} />}
          />
        ))}
      </FormGroup>
      <FormControlLabel
        label="Near the marker, not at it"
        disabled={disabled || acts.length === 0}
        control={<Checkbox size="small" checked={near} onChange={(_event, on) => set(acts, on)} />}
      />
      <Typography variant="caption" color="text.secondary">
        Visitors read “{subject.acts ? lifeLine(subject.label, acts, near) : `Commemorates: ${subject.label}`}”
      </Typography>
    </FormControl>
  );
}

export function LifeMarkerFields({ subjects, onChange, inscription, cut, disabled }: {
  subjects: readonly CommemoratedSubjectValue[];
  onChange: (subjects: CommemoratedSubjectValue[]) => void;
  /** The inscription's text field, as the dialog's form holds it. */
  inscription: FieldProps<string>;
  /** Whether the map cut the inscription the place holds. */
  cut: boolean;
  disabled: boolean;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {subjects.map(subject => (
        <LifeActs
          key={subject.item}
          subject={subject}
          onChange={changed => onChange(subjects.map(listed => (listed.item === changed.item ? changed : listed)))}
          disabled={disabled}
        />
      ))}
      <TextField
        label="Inscription"
        {...inscription}
        helperText={inscription.helperText ?? (cut
          ? 'Cut at 255 characters by OpenStreetMap: type the rest from a photo of the marker'
          : 'What the marker says, in its own language')}
        disabled={disabled}
        fullWidth
        size="small"
        multiline
        minRows={2}
        maxRows={10}
        slotProps={{ htmlInput: { dir: 'auto' } }}
      />
    </Box>
  );
}
