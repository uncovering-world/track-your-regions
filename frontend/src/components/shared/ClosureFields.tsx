/**
 * The fields a curator gives a closure and a season with (#2649, mocks C6 and
 * C7): why it is closed, until which year and month, and the months a season
 * opens and closes. The proposal card and the curate dialog draw the same
 * lists, so an answer means the same on both. The curate dialog asks two more
 * (#3378): whether it is of the whole place or of a part of it, and since when.
 */

import { MenuItem, Stack, TextField, Typography } from '@mui/material';
import { CLOSURE_REASONS, CLOSURE_REASON_WORDS, PART_WORDS_MAX, type ClosureReason } from '@tyr/shared/lifetime';
import { monthNames } from '../../utils/dateFormat';
import { AnswerChoice } from './ReasonPick';

/** What a closure or a season is of, as a curator gives it: nothing said yet, the whole place, or a part of it in their words. */
export interface PickedPart { of: 'whole' | 'part' | ''; words: string }

/** The pick a held closure or season stands for, or none said for one being added. */
export const pickedPart = (row: { part: string | null } | null): PickedPart =>
  (row ? { of: row.part === null ? 'whole' : 'part', words: row.part ?? '' } : { of: '', words: '' });

/** The part the pick stands for: its words, null for the whole place, or undefined while either is still to be said. */
export function partOf(pick: PickedPart): string | null | undefined {
  if (pick.of === 'whole') return null;
  return pick.of === 'part' ? pick.words.trim() || undefined : undefined;
}

/** The question whether it is of the whole place or of a part of it, and which part. */
export function PartQuestion({ question, example, value, onChange, disabled = false }: {
  /** "What is closed?" */
  question: string;
  /** A part as a curator would name it, in one sentence under the field. */
  example: string;
  value: PickedPart; onChange: (part: PickedPart) => void; disabled?: boolean;
}) {
  return (
    <Stack spacing={1.75}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{question}</Typography>
      <AnswerChoice label={question} value={value.of} onChange={(of) => onChange({ of, words: value.words })} disabled={disabled}
        answers={[{ value: 'whole', label: 'The whole place' }, { value: 'part', label: 'A part of it' }]} />
      {value.of === 'part' && (
        <TextField
          size="small" fullWidth label="Which part" value={value.words} disabled={disabled} helperText={example}
          onChange={(e) => onChange({ of: 'part', words: e.target.value })}
          slotProps={{ htmlInput: { maxLength: PART_WORDS_MAX } }}
        />
      )}
    </Stack>
  );
}

/** A closure's end as picked: a year, and a month where one is picked; '' while none is. */
export interface PickedEnd { year: number | ''; month: number | '' }

/** The end the pick stands for, or undefined while no year is picked. */
export function endOf(pick: PickedEnd): { year: number; month: number | null; day: null } | undefined {
  return pick.year === '' ? undefined : { year: pick.year, month: pick.month === '' ? null : pick.month, day: null };
}

/** The years a closure's end is picked from: this year and the ten after it, and the one already held. */
function endYears(held: number | ''): number[] {
  const year = new Date().getFullYear();
  const years = Array.from({ length: 11 }, (_, i) => year + i);
  return held === '' || years.includes(held) ? years : [held, ...years];
}

/** Why it is closed, or not known (''); the proposal card labels it "Why closed". */
export function ClosureReasonField({ value, onChange, label = 'Reason' }: {
  value: ClosureReason | ''; onChange: (why: ClosureReason | '') => void; label?: string;
}) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value as ClosureReason | '')} sx={{ minWidth: 200 }}>
      <MenuItem value="">Not known</MenuItem>
      {CLOSURE_REASONS.map((code) => <MenuItem key={code} value={code}>{CLOSURE_REASON_WORDS[code]}</MenuItem>)}
    </TextField>
  );
}

/**
 * Until which year, and which month of it. The proposal card asks "Until
 * when?" above them, so labels them "Year" and "Month", and disables them
 * where the curator says no end is known.
 */
export function ClosureEndFields({ value, onChange, yearLabel = 'Until', disabled = false }: {
  value: PickedEnd; onChange: (end: PickedEnd) => void; yearLabel?: string; disabled?: boolean;
}) {
  return (
    <Stack direction="row" spacing={1} role="group" aria-label="Closed until">
      <TextField
        select size="small" label={yearLabel} value={value.year} disabled={disabled} sx={{ minWidth: 110 }}
        onChange={(e) => onChange({ year: e.target.value === '' ? '' : Number(e.target.value), month: value.month })}
      >
        <MenuItem value="">Year</MenuItem>
        {endYears(value.year).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
      </TextField>
      <TextField
        select size="small" label="Month" value={value.month} disabled={disabled || value.year === ''} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ year: value.year, month: e.target.value === '' ? '' : Number(e.target.value) })}
      >
        <MenuItem value="">Any month</MenuItem>
        {monthNames().map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
    </Stack>
  );
}

/** Since which year, typed, as a closure may have begun long ago, and which month of it. */
export function ClosureStartFields({ value, onChange }: { value: PickedEnd; onChange: (start: PickedEnd) => void }) {
  return (
    <Stack direction="row" spacing={1} role="group" aria-label="Closed since">
      <TextField
        size="small" label="Closed since" placeholder="Year" value={value.year} sx={{ width: 130 }}
        onChange={(e) => {
          const year = Number(e.target.value.replace(/\D/g, '').slice(0, 4));
          onChange({ year: year || '', month: value.month });
        }}
        slotProps={{ htmlInput: { inputMode: 'numeric' }, inputLabel: { shrink: true } }}
      />
      <TextField
        select size="small" label="Month" value={value.month} disabled={value.year === ''} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ year: value.year, month: e.target.value === '' ? '' : Number(e.target.value) })}
      >
        <MenuItem value="">Any month</MenuItem>
        {monthNames().map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
    </Stack>
  );
}

/** The months a season opens from and closes after, each '' while none is picked. */
export function SeasonMonthsFields<M extends number | ''>({ from, until, onChange }: {
  from: M; until: M; onChange: (months: { from: number | M; until: number | M }) => void;
}) {
  const months = monthNames();
  return (
    <Stack direction="row" spacing={1}>
      <TextField select size="small" label="Open from" value={from} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ from: Number(e.target.value), until })}>
        {months.map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="To" value={until} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ from, until: Number(e.target.value) })}>
        {months.map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
    </Stack>
  );
}
