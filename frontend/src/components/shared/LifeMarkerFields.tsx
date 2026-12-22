/**
 * What a famous person's marker says, as a curator corrects it (ADR-0279
 * decision 6): what each person did at the place and in which years, and the
 * inscription.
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

import { useState } from 'react';
import { Box, Checkbox, FormControl, FormControlLabel, FormGroup, FormLabel, TextField, Typography } from '@mui/material';
import { LAST_MARKER_YEAR, LIFE_ACTS, LIFE_MARKERS_SOURCE_ID, type LifeAct } from '@tyr/shared/commemorates';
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

/** Whether the first year is after the last, which the line cannot say and the server refuses. */
const yearsRunBackwards = ({ fromYear, untilYear }: CommemoratedSubjectValue): boolean =>
  fromYear !== undefined && untilYear !== undefined && fromYear > untilYear;

/** One of the two years. Digits alone, so a year is typed and never stepped to; an empty field is no year. */
function YearField({ label, value, onChange, error, disabled }: {
  label: string;
  value: number | undefined;
  onChange: (year: number | undefined) => void;
  error?: boolean;
  disabled: boolean;
}) {
  return (
    <TextField
      label={label}
      value={value ?? ''}
      onChange={(event) => {
        const year = Number(event.target.value.replace(/\D/g, ''));
        if (year <= LAST_MARKER_YEAR) onChange(year || undefined);
      }}
      error={error}
      disabled={disabled}
      size="small"
      sx={{ width: 120 }}
      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
    />
  );
}

/** One person's acts, ticked, and the years, with the line they make. */
function LifeActs({ subject, onChange, disabled }: {
  subject: CommemoratedSubjectValue;
  onChange: (subject: CommemoratedSubjectValue) => void;
  disabled: boolean;
}) {
  const acts = subject.acts ?? [];
  const near = subject.near === true;
  const backwards = yearsRunBackwards(subject);
  // One the list held with no life said is commemorated there, and is again once all that was entered is taken off.
  const [saidNoLife] = useState(subject.acts === undefined);
  // A year taken off leaves no key, the shape a life without one has, so typing it and clearing it is no change.
  const change = (said: Partial<Pick<CommemoratedSubjectValue, 'acts' | 'near' | 'fromYear' | 'untilYear'>>) => {
    const { acts: nextActs, near: nextNear, fromYear, untilYear, ...rest } = { ...subject, acts, near, ...said };
    const years = { ...(fromYear ? { fromYear } : {}), ...(untilYear ? { untilYear } : {}) };
    const nothingSaid = nextActs.length === 0 && !fromYear && !untilYear;
    onChange(saidNoLife && nothingSaid ? rest : { ...rest, acts: nextActs, near: nextNear && nextActs.length > 0, ...years });
  };
  const set = (next: LifeAct[], nextNear: boolean) => change({ acts: next, near: nextNear });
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
      <Box sx={{ display: 'flex', gap: 1, my: 1 }}>
        <YearField label="From year" value={subject.fromYear} onChange={fromYear => change({ fromYear })} error={backwards} disabled={disabled} />
        <YearField label="Until year" value={subject.untilYear} onChange={untilYear => change({ untilYear })} error={backwards} disabled={disabled} />
      </Box>
      {backwards ? (
        <Typography variant="caption" color="error">The first year is after the last</Typography>
      ) : (
        <Typography variant="caption" color="text.secondary">
          Visitors read “{subject.acts
            ? lifeLine(subject.label, { acts, near, from: subject.fromYear, until: subject.untilYear })
            : `Commemorates: ${subject.label}`}”
        </Typography>
      )}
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
