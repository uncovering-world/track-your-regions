/**
 * What is said of a place of a famous person's life, as a curator corrects it
 * (ADR-0279 decision 6, ADR-0293): what each person did at the place and in
 * which years, and, on a marker, the inscription.
 *
 * The run reads the acts off the inscription and is wrong now and then: it
 * reads Giacomo Leopardi's marker in Naples as a home, and he died there. The
 * curator ticks what the stone says, and under the boxes stands the line a
 * visitor will read. An act belongs to its subject on *Commemorates*, so it is
 * sent with that list and the list is then the curator's.
 *
 * OpenStreetMap keeps the first 255 characters of an inscription, so Hans
 * Christian Andersen's in Vienna stops inside his name. The curator types the
 * rest from a photo of the marker. A house has no inscription: its people and
 * their acts are read off its Wikipedia article and the people's own data.
 *
 * Above what each did stands their portrait (`PersonPortraitField`), which is
 * saved apart from the form: of the people the place holds, since one just
 * added to the list is not yet a person of it.
 */

import { useState } from 'react';
import { Box, Checkbox, FormControl, FormControlLabel, FormGroup, FormLabel, TextField, Typography } from '@mui/material';
import { LAST_MARKER_YEAR, LIFE_ACTS, LIFE_HOMES_SOURCE_ID, LIFE_SOURCE_IDS, type LifeAct } from '@tyr/shared/commemorates';
import type { ExperienceDetail } from '../../api/experiences';
import type { FieldProps } from '../../hooks/useEditForm';
import type { CommemoratedSubjectValue } from './CommemoratesField';
import { lifeLine } from './lifeWords';
import { PersonPortraitField } from './PersonPortraitField';

const ACT_LABELS: Record<LifeAct, string> = {
  born: 'Was born', lived: 'Lived', studied: 'Studied', worked: 'Worked', held: 'Was held prisoner', died: 'Died',
};

/** Whether the place is one of a famous person's life: a source of the kind holds it, or its card already says what somebody did there. */
export function marksALife(
  kinds: readonly { source_id: number }[] | undefined, details: Pick<ExperienceDetail, 'commemorates' | 'metadata'> | undefined,
): boolean {
  return !!kinds?.some(kind => LIFE_SOURCE_IDS.includes(kind.source_id))
    || !!details?.commemorates?.some(subject => subject.acts)
    || typeof details?.metadata?.inscription === 'string';
}

/** Whether it is the house itself, which carries no inscription; one a marker's text is held of is corrected as the marker. */
export function isHouseOfALife(
  kinds: readonly { source_id: number }[] | undefined, details: Pick<ExperienceDetail, 'metadata'> | undefined,
): boolean {
  return !!kinds?.some(kind => kind.source_id === LIFE_HOMES_SOURCE_ID) && typeof details?.metadata?.inscription !== 'string';
}

/**
 * The place's list as the curator leaves it: a person they add is one whose life
 * it was part of, with nothing ticked yet, never one it commemorates.
 */
export function withLives(before: readonly CommemoratedSubjectValue[], after: readonly CommemoratedSubjectValue[]): CommemoratedSubjectValue[] {
  const listed = new Set(before.map(subject => subject.item));
  return after.map(subject => (listed.has(subject.item) || subject.acts ? subject : { ...subject, acts: [], near: false }));
}

/** The place as its own read has it: whose life it was part of, and where the curator opened it. */
export interface PlaceOfLives {
  id: number;
  regionId: number | null;
  people: ExperienceDetail['commemorates'];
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
function LifeActs({ subject, place, onChange, disabled }: {
  subject: CommemoratedSubjectValue;
  /** What the acts happened at or near. */
  place: 'marker' | 'house';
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
        label={`Near the ${place}, not at it`}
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

export function LifeMarkerFields({ subjects, place, onChange, house = false, inscription, cut, disabled }: {
  subjects: readonly CommemoratedSubjectValue[];
  place: PlaceOfLives;
  onChange: (subjects: CommemoratedSubjectValue[]) => void;
  /** The house itself, which has no inscription to correct. */
  house?: boolean;
  /** The inscription's text field, as the dialog's form holds it. */
  inscription: FieldProps<string>;
  /** Whether the map cut the inscription the place holds. */
  cut: boolean;
  disabled: boolean;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {subjects.map(subject => {
        const person = place.people.find(({ qid, acts }) => qid === subject.item && acts);
        return (
          <Box key={subject.item} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {person && <PersonPortraitField person={person} placeId={place.id} regionId={place.regionId} disabled={disabled} />}
            <LifeActs
              subject={subject}
              place={house ? 'house' : 'marker'}
              onChange={changed => onChange(subjects.map(listed => (listed.item === changed.item ? changed : listed)))}
              disabled={disabled}
            />
          </Box>
        );
      })}
      {!house && <TextField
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
      />}
    </Box>
  );
}
